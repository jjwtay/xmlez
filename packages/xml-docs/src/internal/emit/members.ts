/** Members of a union that stand for the same element: which of them reads and writes it. */

import type { ChoiceMember } from "../model.js";
import type { EmitContext } from "./context.js";
import { access, nameKey, readName, writeName } from "./names.js";

/** The members for one element. */
interface ElementMembers {
  readonly kind: string;
  readonly nil: ChoiceMember | undefined;
  /** The others, which have an `@xmlType` each when there are several. */
  readonly values: readonly ChoiceMember[];
}

function byElement(members: readonly ChoiceMember[]): readonly ElementMembers[] {
  return [...new Set(members.map((member) => member.kind))].map((kind) => {
    const same = members.filter((member) => member.kind === kind);
    return {
      kind,
      nil: same.find((member) => member.nil !== undefined),
      values: same.filter((member) => member.nil === undefined),
    };
  });
}

/** The reader of one element: by `xsi:nil`, and then by `xsi:type`. */
function readerOf(
  { nil, values }: ElementMembers,
  union: string,
  reader: (typeName: string) => string,
  context: EmitContext,
): string {
  const [first] = values;
  let read = "(_element, path) => onlyNil(path)";
  if (first !== undefined && values.length === 1) {
    read = reader(first.typeName);
  } else if (values.length > 1) {
    const fallback = values.find((member) => member.xsiType?.optional === true);
    const readers = values.flatMap(({ typeName, xsiType }) =>
      xsiType === undefined
        ? []
        : [`${nameKey(readName(xsiType.namespace, xsiType.value), context)}: ${reader(typeName)}`],
    );
    read = `byXsiType<${union}>(${fallback === undefined ? "undefined" : reader(fallback.typeName)}, { ${readers.join(", ")} })`;
  }
  return nil === undefined ? read : `nilOr<${union}>(${reader(nil.typeName)}, ${read})`;
}

/** An object with the reader of each element. */
export function emitReaders(
  members: readonly ChoiceMember[],
  union: string,
  reader: (typeName: string) => string,
  context: EmitContext,
): string {
  const entries = byElement(members).flatMap((same) => {
    const member = same.nil ?? same.values[0];
    return member === undefined
      ? []
      : [
          `${nameKey(readName(member.namespace, member.xmlName), context)}: ${readerOf(same, union, reader, context)}`,
        ];
  });
  return `{ ${entries.join(", ")} }`;
}

function writeOf({ typeName, namespace, xmlName }: ChoiceMember): string {
  return `children.push(write${typeName}(item, ${JSON.stringify(writeName(namespace, xmlName))}));`;
}

/** Statements that write `item` as the member it is, for one element. */
function writersOf({ nil, values }: ElementMembers): readonly string[] {
  const property = values[0]?.xsiType?.property;
  const write =
    values.length < 2 || property === undefined
      ? values.map(writeOf)
      : [
          `switch (${access("item", property)}) {`,
          ...values.flatMap((member) => [
            ...(member.xsiType?.optional === true ? ["  case undefined:"] : []),
            `  case ${JSON.stringify(member.xsiType?.value)}:`,
            `    ${writeOf(member)}`,
            "    break;",
          ]),
          "}",
        ];
  if (nil?.nil === undefined) {
    return write;
  }
  return values.length === 0
    ? [writeOf(nil)]
    : [
        `if (${JSON.stringify(nil.nil)} in item) {`,
        `  ${writeOf(nil)}`,
        "} else {",
        ...write.map((line) => `  ${line}`),
        "}",
      ];
}

/** A `switch` that writes `item` by its kind. */
export function emitWriters(discriminant: string, members: readonly ChoiceMember[]): string {
  const cases = byElement(members).flatMap((same) => [
    `      case ${JSON.stringify(same.kind)}:`,
    ...writersOf(same).map((line) => `        ${line}`),
    "        break;",
  ]);
  return [`    switch (${access("item", discriminant)}) {`, ...cases, "    }"].join("\n");
}

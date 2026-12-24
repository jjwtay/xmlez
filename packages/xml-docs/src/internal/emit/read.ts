/** Emits a type's reader function. */

import type { FieldModel, TypeModel } from "../model.js";
import { defaultOf } from "./defaults.js";
import { declaredAttributes, mayBeAbsent, optionalElementReader } from "./empty.js";
import { emitReaders } from "./members.js";
import { uses } from "./usage.js";
import { key, readName, writeName } from "./names.js";
import { blankAwareReader, elementReader, rejectsBlank, scalarReader } from "./scalars.js";
import type { EmitContext } from "./context.js";

/** Names the parameters of a reader, prefixing those the body does not use with `_`. */
function parameters(body: string): string {
  const name = (parameter: string): string => (uses(body, parameter) ? parameter : `_${parameter}`);
  return [
    `${name("element")}: XmlElement`,
    `${name("path")}: string`,
    `${name("scope")}: Scope`,
    `${name("options")}: XmlReadOptions`,
  ]
    .map((parameter) => `  ${parameter},\n`)
    .join("");
}

/**
 * The readers of a union's members, and the type they read. An empty element
 * can be left out unless the field requires exactly one.
 */
function memberReaders(
  field: FieldModel & { readonly repeated: boolean },
  members: readonly { readonly typeName: string }[],
  context: EmitContext,
): {
  readonly reader: (typeName: string) => string;
  readonly union: string;
  readonly mayBeAbsent: boolean;
} {
  const canLeaveOut = field.optional || field.repeated;
  const absent =
    canLeaveOut &&
    members.some((member) => mayBeAbsent({ kind: "object", name: member.typeName }, context));
  return {
    reader: (name) =>
      canLeaveOut
        ? optionalElementReader({ kind: "object", name }, context)
        : elementReader({ kind: "object", name }),
    union: [
      ...members.map((member) => context.typeRef(member.typeName)),
      ...(absent ? ["undefined"] : []),
    ].join(" | "),
    mayBeAbsent: absent,
  };
}

/** A reader that also reads the nil element: as `null`, or as the type for it. */
function nilAware(
  field: FieldModel & { kind: "element" | "typed" },
  read: string,
  union: string,
  context: EmitContext,
): string {
  if (field.nil !== undefined) {
    const { typeName } = field.nil;
    const reader = elementReader({ kind: "object", name: typeName });
    return `nilOr<${union} | ${context.typeRef(typeName)}>(${reader}, ${read})`;
  }
  return field.nillable ? `nillable(${read})` : read;
}

/** A single value that has to be there, or else its `@default` when errors are reported. */
function requiredField(field: FieldModel, single: string, place: string): string {
  const path = place === "" ? "path" : `path + ${JSON.stringify(place)}`;
  const read = `required(${single}, ${path})`;
  const value = defaultOf(field);
  return value === undefined || (field.kind !== "attribute" && field.kind !== "element")
    ? read
    : `orDefault((options) => ${read}, ${path}, ${JSON.stringify(readName(field.namespace, field.xmlName))}, ${value}, options)`;
}

export function emitRead(type: TypeModel, context: EmitContext): string {
  const lines: string[] = [];
  const entries: string[] = [];
  const consumed = type.fields.flatMap((field) => {
    switch (field.kind) {
      case "element":
      case "list":
      case "typed":
        return [readName(field.namespace, field.xmlName)];
      case "choice":
        return field.members.map((member) => readName(member.namespace, member.xmlName));
      default:
        return [];
    }
  });
  const attributes = declaredAttributes(type);
  const qualifiedAttributes = type.fields.some(
    (field) => field.kind === "attribute" && field.namespace !== undefined,
  );
  const hasText = type.fields.some(
    (field) => field.kind === "text" || (field.kind === "choice" && field.text),
  );

  // Below an element that keeps its attributes, the declarations among them are kept.
  const keeper = type.fields.findIndex((field) => field.kind === "anyAttribute");
  const scope = keeper === -1 ? "scope" : "keptScope";

  type.fields.forEach((field, index) => {
    const variable = `v${index}`;
    let expression: string;
    let present = `${variable} === undefined`;
    // The readers of a single value are told when one is needed.
    const last = field.optional ? "options" : "options, true";
    switch (field.kind) {
      case "kind":
        entries.push(`    ${key(field.property)}: ${JSON.stringify(field.value)},`);
        return;
      case "nil":
        entries.push(`    ${key(field.property)}: true,`);
        return;
      case "typeName":
        if (!field.optional) {
          entries.push(`    ${key(field.property)}: ${JSON.stringify(field.value)},`);
          return;
        }
        expression = `xsiTypeOf(element, scope, options) === ${JSON.stringify(readName(field.namespace, field.value))} ? ${JSON.stringify(field.value)} : undefined`;
        break;
      case "typed": {
        const members = memberReaders(field, field.members, context);
        const readers = field.members.map(
          (member) =>
            `${JSON.stringify(readName(member.namespace, member.value))}: ${members.reader(member.typeName)}`,
        );
        const fallback =
          field.fallback === undefined ? "undefined" : members.reader(field.fallback);
        const byType = `byXsiType<${members.union}>(${fallback}, { ${readers.join(", ")} })`;
        const reader = nilAware(field, byType, members.union, context);
        const name = JSON.stringify(readName(field.namespace, field.xmlName));
        if (field.repeated) {
          expression = `many(element, path, ${scope}, ${name}, ${reader}, options)`;
          if (members.mayBeAbsent) {
            expression = `present(${expression})`;
          }
          present = `${variable}.length === 0`;
        } else {
          expression = `one(element, path, ${scope}, ${name}, ${reader}, ${last})`;
          if (!field.optional) {
            expression = requiredField(field, expression, `/${field.xmlName}`);
          }
        }
        break;
      }
      case "attribute":
        expression =
          field.namespace === undefined
            ? `attribute(element, ${JSON.stringify(field.xmlName)}, path, ${blankAwareReader(field.type)}, ${last})`
            : `qualifiedAttribute(element, scope, ${JSON.stringify(readName(field.namespace, field.xmlName))}, path + ${JSON.stringify(`/@${writeName(field.namespace, field.xmlName)}`)}, ${blankAwareReader(field.type)}, ${last})`;
        if (!field.optional) {
          expression = requiredField(
            field,
            expression,
            `/@${writeName(field.namespace, field.xmlName)}`,
          );
        }
        break;
      case "anyAttribute":
        expression = qualifiedAttributes
          ? `otherQualifiedAttributes(element, scope, ${JSON.stringify(attributes)}, options)`
          : `otherAttributes(element, scope, ${JSON.stringify(attributes)})`;
        present = `Object.keys(${variable}).length === 0`;
        break;
      case "text":
        if (field.optional) {
          expression = `optionalText(element, path, ${blankAwareReader(field.type)}, options)`;
        } else if (rejectsBlank(field.type)) {
          expression = `required(${blankAwareReader(field.type)}(textOf(element), path, options), path)`;
        } else {
          expression = `${scalarReader(field.type)}(textOf(element), path, options)`;
        }
        break;
      case "any":
        expression = `rawChildren(element, scope, ${JSON.stringify(consumed)}, ${String(!hasText)}, options)`;
        present = `${variable}.length === 0`;
        break;
      case "element": {
        const name = JSON.stringify(readName(field.namespace, field.xmlName));
        const read =
          field.optional || field.repeated
            ? optionalElementReader(field.type, context)
            : elementReader(field.type);
        const absent = (field.optional || field.repeated) && mayBeAbsent(field.type, context);
        const own = field.type.kind === "object" ? context.typeRef(field.type.name) : "";
        const reader = nilAware(field, read, absent ? `${own} | undefined` : own, context);
        if (field.repeated) {
          expression = `many(element, path, ${scope}, ${name}, ${reader}, options)`;
          if (mayBeAbsent(field.type, context)) {
            expression = `present(${expression})`;
          }
          present = `${variable}.length === 0`;
        } else {
          expression = `one(element, path, ${scope}, ${name}, ${reader}, ${last})`;
          if (!field.optional) {
            expression = requiredField(field, expression, `/${field.xmlName}`);
          }
        }
        break;
      }
      case "list": {
        const items = `many(list, listPath, listScope, ${JSON.stringify(readName(field.namespace, field.itemName))}, ${optionalElementReader(field.type, context)}, options)`;
        const reader = `listElement(${JSON.stringify(readName(field.namespace, field.itemName))}, (list, listPath, listScope) => ${mayBeAbsent(field.type, context) ? `present(${items})` : items})`;
        expression = `one(element, path, ${scope}, ${JSON.stringify(readName(field.namespace, field.xmlName))}, ${reader}, options)`;
        if (!field.optional) {
          expression = `${expression} ?? []`;
        }
        break;
      }
      case "choice": {
        const members = memberReaders(field, field.members, context);
        const readers = emitReaders(field.members, members.union, members.reader);
        if (field.text || field.repeated) {
          expression = field.text
            ? `mixed<string | ${members.union}>(element, path, ${scope}, ${readers}, options)`
            : `choice<${members.union}>(element, path, ${scope}, ${readers}, options)`;
          if (members.mayBeAbsent) {
            expression = `present(${expression})`;
          }
          present = `${variable}.length === 0`;
        } else {
          expression = `oneOf<${members.union}>(element, path, ${scope}, ${readers}, ${last})`;
          if (!field.optional) {
            expression = requiredField(field, expression, "");
          }
        }
        break;
      }
    }
    const line = `  const ${variable} = ${expression};`;
    if (index === keeper) {
      lines.unshift(line);
    } else {
      lines.push(line);
    }
    entries.push(
      field.optional
        ? `    ...(${present} ? {} : { ${key(field.property)}: ${variable} }),`
        : `    ${key(field.property)}: ${variable},`,
    );
  });
  if (uses(lines.join("\n"), "keptScope")) {
    lines.splice(1, 0, `  const keptScope = keeping(v${keeper}, scope);`);
  }
  const any = type.fields.some((field) => field.kind === "any");
  lines.unshift(
    "  if (options.onReport !== undefined) {",
    `    reportUnread(element, path, scope, ${any ? '"any"' : JSON.stringify(consumed)}, ${keeper === -1 ? JSON.stringify(attributes) : '"any"'}, ${String(hasText || any)}, options);`,
    "  }",
  );
  const body = type.isClass
    ? [...lines, `  return new ${context.typeRef(type.name)}({`, ...entries, "  });"].join("\n")
    : [...lines, "  return {", ...entries, "  };"].join("\n");
  return [
    `function read${type.name}(\n${parameters(body)}): ${context.typeRef(type.name)} {`,
    body,
    "}",
  ].join("\n");
}

/** Marks the values of a property with `@xmlInteger` or `@xmlDecimal`. */

import type { Node } from "typescript/ast";
import type { FieldModel, ScalarType } from "../model.js";
import type { Extraction } from "./state.js";

/** A tag that says more about the values: the type it makes of a scalar, if it can be on it. */
interface NumberTag {
  readonly name: string;
  readonly requirement: string;
  readonly mark: (type: ScalarType) => ScalarType | undefined;
}

const NUMBER_TAGS: readonly NumberTag[] = [
  {
    name: "xmlInteger",
    requirement:
      "@xmlInteger requires a number, an array of numbers, or numbers with string literals",
    mark: (type) =>
      type.kind === "number" || (type.kind === "enum" && type.allowNumber)
        ? { ...type, integer: true }
        : undefined,
  },
  {
    name: "xmlDecimal",
    requirement: "@xmlDecimal requires a string or an array of strings",
    mark: (type) => (type.kind === "string" ? { ...type, decimal: true } : undefined),
  },
];

function markScalar(type: ScalarType, mark: NumberTag["mark"]): ScalarType | undefined {
  if (type.kind !== "tokens") {
    return mark(type);
  }
  const item = markScalar(type.item, mark);
  return item === undefined ? undefined : { ...type, item };
}

function markField(field: FieldModel, mark: NumberTag["mark"]): FieldModel | undefined {
  switch (field.kind) {
    case "attribute":
    case "text": {
      const type = markScalar(field.type, mark);
      return type === undefined ? undefined : { ...field, type };
    }
    case "element":
    case "list": {
      const type = field.type.kind === "object" ? undefined : markScalar(field.type, mark);
      return type === undefined ? undefined : { ...field, type };
    }
    default:
      return undefined;
  }
}

/** The field with what the number tags among `names` say; reports a tag that does not fit. */
export function withNumberTags(
  state: Extraction,
  field: FieldModel,
  names: ReadonlySet<string>,
  node: Node,
): FieldModel | undefined {
  let marked = field;
  for (const { name, requirement, mark } of NUMBER_TAGS) {
    if (names.has(name)) {
      const next = markField(marked, mark);
      if (next === undefined) {
        state.report(node, requirement);
        return undefined;
      }
      marked = next;
    }
  }
  return marked;
}

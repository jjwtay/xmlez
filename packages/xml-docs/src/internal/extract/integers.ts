/** Marks the numbers of a property with `@xmlInteger`. */

import type { Node } from "typescript/ast";
import type { FieldModel, ScalarType, ValueType } from "../model.js";
import type { Extraction } from "./state.js";

const INTEGER_REQUIREMENT =
  "@xmlInteger requires a number, an array of numbers, or numbers with string literals";

function integerScalar(type: ScalarType): ScalarType | undefined {
  switch (type.kind) {
    case "number":
      return { ...type, integer: true };
    case "enum":
      return type.allowNumber ? { ...type, integer: true } : undefined;
    case "tokens": {
      const item = integerScalar(type.item);
      return item === undefined ? undefined : { ...type, item };
    }
    default:
      return undefined;
  }
}

function integerValue(type: ValueType): ValueType | undefined {
  return type.kind === "object" ? undefined : integerScalar(type);
}

function integersOf(field: FieldModel): FieldModel | undefined {
  switch (field.kind) {
    case "attribute":
    case "text": {
      const type = integerScalar(field.type);
      return type === undefined ? undefined : { ...field, type };
    }
    case "element":
    case "list": {
      const type = integerValue(field.type);
      return type === undefined ? undefined : { ...field, type };
    }
    default:
      return undefined;
  }
}

/** The field of a property with `@xmlInteger`; reports a property without numbers. */
export function withIntegers(
  state: Extraction,
  field: FieldModel,
  node: Node,
): FieldModel | undefined {
  const marked = integersOf(field);
  if (marked === undefined) {
    state.report(node, INTEGER_REQUIREMENT);
  }
  return marked;
}

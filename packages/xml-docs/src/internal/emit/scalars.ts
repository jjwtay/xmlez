/** Generated expressions that read and write scalar values. */

import type { ScalarType, ValueType } from "../model.js";

/** An expression for the XML text of a scalar value. */
export function scalarText(type: ScalarType, value: string): string {
  return type.kind === "tokens" ? `${value}.map(String).join(" ")` : `String(${value})`;
}

export function scalarReader(type: ScalarType): string {
  switch (type.kind) {
    case "string":
      return "scalarString";
    case "number":
      return "scalarNumber";
    case "boolean":
      return "scalarBoolean";
    case "enum":
      return type.allowNumber
        ? `scalarEnumOrNumber(${JSON.stringify(type.values)})`
        : `scalarEnum(${JSON.stringify(type.values)})`;
    case "tokens":
      return `tokens(${scalarReader(type.item)})`;
  }
}

export function elementReader(type: ValueType): string {
  return type.kind === "object" ? `read${type.name}` : `scalarElement(${scalarReader(type)})`;
}

export function elementWriter(type: ValueType, value: string, name: string): string {
  return type.kind === "object"
    ? `write${type.name}(${value}, ${JSON.stringify(name)})`
    : `createElement(${JSON.stringify(name)}, {}, textNodes(${scalarText(type, value)}))`;
}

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

const BLANK = /^[ \t\r\n]*$/;

/**
 * Whether blank text is never a value of the type, so that the `emptyScalars`
 * read option applies to it: a number, a boolean, or an enumeration without a
 * blank value. An empty list of values is a value.
 */
export function rejectsBlank(type: ValueType): boolean {
  switch (type.kind) {
    case "number":
    case "boolean":
      return true;
    case "enum":
      return !type.values.some((value) => BLANK.test(value));
    default:
      return false;
  }
}

/** A scalar reader that reads blank text as `undefined` when the read options say so. */
export function blankAwareReader(type: ScalarType): string {
  return rejectsBlank(type) ? `orAbsent(${scalarReader(type)})` : scalarReader(type);
}

export function elementReader(type: ValueType): string {
  return type.kind === "object" ? `read${type.name}` : `scalarElement(${blankAwareReader(type)})`;
}

export function elementWriter(type: ValueType, value: string, name: string): string {
  return type.kind === "object"
    ? `write${type.name}(${value}, ${JSON.stringify(name)})`
    : `createElement(${JSON.stringify(name)}, {}, textNodes(${scalarText(type, value)}))`;
}

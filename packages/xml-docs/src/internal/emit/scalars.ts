/** Generated expressions that read and write scalar values. */

import type { ScalarType, ValueType } from "../model.js";

/** The function that writes one value. */
function writerOf(type: ScalarType): string {
  if ("integer" in type) {
    return "integerText";
  }
  return type.kind === "number" || (type.kind === "enum" && type.allowNumber)
    ? "numberText"
    : "String";
}

/** An expression for the XML text of a scalar value. */
export function scalarText(type: ScalarType, value: string): string {
  return type.kind === "tokens"
    ? `${value}.map(${writerOf(type.item)}).join(" ")`
    : `${writerOf(type)}(${value})`;
}

export function scalarReader(type: ScalarType): string {
  switch (type.kind) {
    case "string":
      return type.decimal === true ? "scalarDecimal" : "scalarString";
    case "number":
      return type.integer === true ? "exactly(scalarNumber)" : "scalarNumber";
    case "bigint":
      return "scalarBigint";
    case "boolean":
      return "scalarBoolean";
    case "enum": {
      const values = JSON.stringify(type.values);
      if (type.allowBigint === true) {
        return `scalarEnumOrBigint(${values})`;
      }
      if (!type.allowNumber) {
        return `scalarEnum(${values})`;
      }
      const reader = `scalarEnumOrNumber(${values})`;
      return type.integer === true ? `exactly(${reader})` : reader;
    }
    case "tokens":
      return `tokens(${scalarReader(type.item)})`;
  }
}

const BLANK = /^[ \t\r\n]*$/;

/**
 * Whether blank text is never a value of the type, so that the `emptyScalars`
 * read option applies to it: a number, a bigint, a decimal, a boolean, or an
 * enumeration without a blank value. An empty list of values is a value.
 */
export function rejectsBlank(type: ValueType): boolean {
  switch (type.kind) {
    case "number":
    case "bigint":
    case "boolean":
      return true;
    case "string":
      return type.decimal === true;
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

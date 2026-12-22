/** The `@default` of a required value as code, for the `errors` read option. */

import type { FieldModel, ScalarType } from "../model.js";

const DECIMAL = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A JSON value as a literal of the type, or `undefined` when it is not of the type. */
function literalOf(type: ScalarType, value: unknown): string | undefined {
  switch (type.kind) {
    case "string":
      return typeof value === "string" && (type.decimal !== true || DECIMAL.test(value))
        ? JSON.stringify(value)
        : undefined;
    case "boolean":
      return typeof value === "boolean" ? String(value) : undefined;
    case "number":
      return typeof value === "number" && (type.integer !== true || Number.isSafeInteger(value))
        ? JSON.stringify(value)
        : undefined;
    case "bigint":
      return Number.isSafeInteger(value) ? `${String(value)}n` : undefined;
    case "enum": {
      if (typeof value === "string") {
        return type.values.includes(value) ? JSON.stringify(value) : undefined;
      }
      if (type.allowBigint === true) {
        return literalOf({ kind: "bigint" }, value);
      }
      return type.allowNumber
        ? literalOf({ kind: "number", ...(type.integer === true ? { integer: true } : {}) }, value)
        : undefined;
    }
    case "tokens": {
      if (!Array.isArray(value)) {
        return undefined;
      }
      const items = value.map((item: unknown) => literalOf(type.item, item));
      return items.includes(undefined) ? undefined : `[${items.join(", ")}]`;
    }
  }
}

/**
 * The value of a field's `@default` tag, as code. Only for an attribute, or an
 * element with a simple type: the text of an element is not among them, since
 * an optional element would then become its default. A tag that is not JSON of
 * the field's type is for people or other tools, and is ignored.
 */
export function defaultOf(field: FieldModel): string | undefined {
  if (
    (field.kind !== "attribute" && field.kind !== "element") ||
    field.type.kind === "object" ||
    (field.kind === "element" && field.repeated)
  ) {
    return undefined;
  }
  const text = field.annotations.find((annotation) => annotation.name === "default")?.text.trim();
  if (text === undefined) {
    return undefined;
  }
  const isBigint =
    field.type.kind === "bigint" || (field.type.kind === "enum" && field.type.allowBigint === true);
  // JSON.parse would round an integer that a number cannot hold.
  return isBigint && /^-?(?:0|[1-9][0-9]*)$/.test(text)
    ? `${text}n`
    : literalOf(field.type, parsed(text));
}

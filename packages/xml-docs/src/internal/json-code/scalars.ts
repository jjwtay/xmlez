/** JSON values as code for the types of attributes, text and simple elements. */

import type { ScalarType } from "../model.js";
import { wrongType } from "./misfit.js";
import { arrayCode } from "./values.js";

const DECIMAL = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;

/** A JSON value as a literal of the type, or `undefined` when it is not of the type. */
export function literalOf(type: ScalarType, value: unknown): string | undefined {
  switch (type.kind) {
    case "string":
      return typeof value === "string" && (type.decimal !== true || DECIMAL.test(value))
        ? JSON.stringify(value)
        : undefined;
    case "boolean":
      return typeof value === "boolean" ? String(value) : undefined;
    case "number":
      return typeof value === "number" &&
        (type.integer === true ? Number.isSafeInteger(value) : Number.isFinite(value))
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

/** What a type accepts, for a message. */
function expected(type: ScalarType): string {
  switch (type.kind) {
    case "string":
      return type.decimal === true ? "a string with a decimal number" : "a string";
    case "number":
      return type.integer === true ? "a safe integer" : "a number";
    case "bigint":
      return "a safe integer";
    case "boolean":
      return "a boolean";
    case "enum": {
      const values = type.values.map((value) => JSON.stringify(value)).join(", ");
      const number =
        type.allowBigint === true || type.integer === true ? "a safe integer" : "a number";
      return `one of ${values}${type.allowNumber || type.allowBigint === true ? ` or ${number}` : ""}`;
    }
    case "tokens":
      return "an array";
  }
}

/** A JSON value as code for the type. Throws a `Misfit` when it is not of the type. */
export function scalarCode(type: ScalarType, value: unknown, path: string): string {
  if (type.kind === "tokens") {
    return arrayCode(value, path, (item, at) => scalarCode(type.item, item, at));
  }
  const code = literalOf(type, value);
  if (code === undefined) {
    throw wrongType(path, expected(type), value);
  }
  return code;
}

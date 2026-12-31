/** Objects and arrays of JSON, and their code. */

import { key } from "../emit/names.js";
import { wrongType } from "./misfit.js";

/** A JSON object. */
export type JsonObject = Readonly<Record<string, unknown>>;

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A property of a JSON object, and not what every object inherits, such as `toString`. */
export function own(object: JsonObject, property: string): unknown {
  return Object.hasOwn(object, property) ? object[property] : undefined;
}

export function requireObject(value: unknown, path: string): JsonObject {
  if (!isJsonObject(value)) {
    throw wrongType(path, "an object", value);
  }
  return value;
}

/** The code of an array, from the code of each item. */
export function arrayCode(
  value: unknown,
  path: string,
  itemCode: (item: unknown, path: string) => string,
): string {
  if (!Array.isArray(value)) {
    throw wrongType(path, "an array", value);
  }
  return `[${value.map((item: unknown, index) => itemCode(item, `${path}/${index}`)).join(", ")}]`;
}

/** The code of an object, from the code of its properties. */
export function objectCode(
  entries: readonly (readonly [property: string, code: string])[],
): string {
  return entries.length === 0
    ? "{}"
    : `{ ${entries.map(([property, code]) => `${key(property)}: ${code}`).join(", ")} }`;
}

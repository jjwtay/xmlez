/** The JSON of a tag as code for the type of its property, for a value that a reader fills in. */

import type { FieldModel } from "./model.js";
import { Misfit } from "./json-code/misfit.js";
import { type TypeContext, fieldCode } from "./json-code/objects.js";

/** The code, or why the JSON does not fit the type. */
export type JsonCode =
  | { readonly code: string; readonly problem?: undefined }
  | { readonly problem: string; readonly code?: undefined };

/** The value of JSON text, or `undefined` when it is none. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const INTEGER = /^-?(?:0|[1-9][0-9]*)$/;

/** An integer as a `bigint`, when the property can have one: `JSON.parse` would round it. */
export function bigintCode(field: FieldModel, json: string): string | undefined {
  if ((field.kind !== "attribute" && field.kind !== "element") || !INTEGER.test(json)) {
    return undefined;
  }
  const { type } = field;
  return type.kind === "bigint" || (type.kind === "enum" && type.allowBigint === true)
    ? `${json}n`
    : undefined;
}

/** JSON text as code for a property. */
export function jsonCode(field: FieldModel, json: string, context: TypeContext): JsonCode {
  const integer = bigintCode(field, json);
  if (integer !== undefined) {
    return { code: integer };
  }
  try {
    return { code: fieldCode(field, parseJson(json), "", context) };
  } catch (error) {
    if (error instanceof Misfit) {
      return { problem: error.message };
    }
    throw error;
  }
}

/** Recognizes `null` in a property's type: the value of an element with `xsi:nil`. */

import { type Type, TypeFlags } from "typescript/sync";
import { isUnion } from "./scalars.js";
import type { Extraction } from "./state.js";

export const NIL_REQUIREMENT =
  "null (xsi:nil) is supported only for an element, or for the items of repeated elements";

/** Whether a union includes `null`. */
export function allowsNull(type: Type): boolean {
  return isUnion(type) && type.getTypes().some((member) => (member.flags & TypeFlags.Null) !== 0);
}

/** A union without `null` and `undefined`; other types are unchanged. */
export function withoutNull(state: Extraction, type: Type): Type {
  // Only unions can contain them, and getNonNullableType would turn `unknown` into `{}`.
  return isUnion(type) ? state.checker.getNonNullableType(type) : type;
}

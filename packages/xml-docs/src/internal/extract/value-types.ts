/** The value type of an element or list item. */

import type { Node } from "typescript/ast";
import type { Type } from "typescript/sync";
import type { ValueType } from "../model.js";
import { isObject, scalarOf, typeNodeOf } from "./scalars.js";
import { requireNamedType } from "./declarations.js";
import { literalsInSourceOrder } from "./literals.js";
import { arrayElementOf } from "./arrays.js";
import type { Extraction } from "./state.js";

export function valueTypeOf(state: Extraction, type: Type, node: Node): ValueType | undefined {
  if (arrayElementOf(state, type) !== undefined) {
    state.report(node, "Nested arrays are not supported");
    return undefined;
  }
  const scalar = scalarOf(type);
  if (scalar !== undefined) {
    return literalsInSourceOrder(state, scalar, typeNodeOf(node));
  }
  if (isObject(type)) {
    const name = requireNamedType(state, type, node);
    return name === undefined ? undefined : { kind: "object", name };
  }
  state.report(node, `Unsupported type '${state.checker.typeToString(type)}'`);
  return undefined;
}

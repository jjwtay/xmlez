/** The default of an attribute, with its references replaced. */

import type { AttributeType } from "../dtd.js";
import { character } from "./references.js";
import type { ReadState } from "./state.js";
import { fail, type TextPosition } from "./text.js";

const PREDEFINED: ReadonlyMap<string, string> = new Map([
  ["lt", "<"],
  ["gt", ">"],
  ["amp", "&"],
  ["quot", '"'],
  ["apos", "'"],
]);
const REFERENCE = /&(?:#(x[\da-fA-F]+|\d+)|([^\s;&#"'<>]+));/g;
const MAX_LENGTH = 1_000_000;

function replaceReferences(
  state: ReadState,
  text: string,
  position: TextPosition,
  open: readonly string[],
): string {
  let length = 0;
  return text.replaceAll(/[\t\n]/g, " ").replaceAll(REFERENCE, (_, code?: string, name = "") => {
    let result = code === undefined ? PREDEFINED.get(name) : character(code, position);
    if (result === undefined) {
      if (open.includes(name)) {
        fail(`Entity &${name}; refers to itself`, position);
      }
      const inner = state.generalEntities.get(name);
      if (inner === undefined) {
        const known = state.generalEntities.has(name);
        fail(`Entity &${name}; is ${known ? "a file, not text" : "not declared"}`, position);
      }
      result = replaceReferences(state, inner, position, [...open, name]);
    }
    length += result.length + 1;
    return length > MAX_LENGTH ? fail("A default value is too long", position) : result;
  });
}

/** The value that a parser gives an attribute that a document leaves out. */
export function defaultValue(
  state: ReadState,
  literal: string,
  type: AttributeType,
  position: TextPosition,
): string {
  const value = replaceReferences(state, literal, position, []);
  return "name" in type && type.name === "CDATA" ? value : value.trim().replaceAll(/ +/g, " ");
}

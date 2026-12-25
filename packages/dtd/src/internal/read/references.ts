/** Replaces references to parameter entities, and references in the values of entities. */

import { loadFailure, loadText } from "./load.js";
import type { ReadState } from "./state.js";
import { fail, type DtdText, type TextPosition } from "./text.js";

/** Far more than any DTD needs: DocBook, one of the largest, takes about 1 million. */
const MAX_EXPANDED = 20_000_000;
/** Literals, in which parameter entities are not replaced, and references. */
const LITERAL_OR_REFERENCE = /"[^"]*"|'[^']*'|%([^\s;%"'<>&]+);/g;
const VALUE_REFERENCE = /%([^\s;%"'<>&]+);|&#(x[\da-fA-F]+|\d+);/g;
const TEXT_DECLARATION = /^<\?xml\s[^]*?\?>/;

/** The entities whose text is being read, from the outermost. */
export type OpenEntities = readonly string[];

/** The text that a reference to a parameter entity stands for. */
export async function entityText(
  state: ReadState,
  name: string,
  position: TextPosition,
  open: OpenEntities,
): Promise<DtdText> {
  if (open.includes(name)) {
    fail(`Parameter entity %${name}; refers to itself`, position);
  }
  const entity = state.parameterEntities.get(name);
  if (entity === undefined) {
    return fail(`Parameter entity %${name}; is not declared`, position);
  }
  let result: DtdText;
  if ("file" in entity) {
    try {
      result = { text: await loadText(state, entity.file), location: entity.file };
    } catch (error) {
      return fail(loadFailure(entity.file, error), position);
    }
  } else {
    result = { ...entity, referredAt: position };
  }
  // The 1 is for references to empty entities, which take time too.
  state.expanded += result.text.length + 1;
  if (state.expanded > MAX_EXPANDED) {
    fail("The parameter entities are too long", position);
  }
  return result;
}

/** Replaces the parameter entities in a declaration, outside of literals. */
export async function expand(
  state: ReadState,
  text: string,
  position: TextPosition,
  open: OpenEntities,
): Promise<string> {
  let result = "";
  let last = 0;
  for (const match of text.matchAll(LITERAL_OR_REFERENCE)) {
    const [reference, name] = match;
    if (name === undefined) {
      continue;
    }
    const entity = await entityText(state, name, position, open);
    const inner = entity.text.replace(TEXT_DECLARATION, "");
    // XML puts a space on both sides, so that a name cannot be made of two parts.
    result += `${text.slice(last, match.index)} ${await expand(state, inner, position, [...open, name])} `;
    last = match.index + reference.length;
  }
  return result + text.slice(last);
}

/** The character of a reference such as `#38` or `#x26`, given without the `#`. */
export function character(code: string, position: TextPosition): string {
  const point = code.startsWith("x") ? Number.parseInt(code.slice(1), 16) : Number(code);
  return point > 0x10ffff || point === 0
    ? fail(`&#${code}; is not a character`, position)
    : String.fromCodePoint(point);
}

/** The text of an entity, from the value in its declaration. */
export async function entityValue(
  state: ReadState,
  value: string,
  position: TextPosition,
  open: OpenEntities,
): Promise<string> {
  let result = "";
  let last = 0;
  for (const match of value.matchAll(VALUE_REFERENCE)) {
    const [reference, name, code = ""] = match;
    result += value.slice(last, match.index);
    result +=
      name === undefined
        ? character(code, position)
        : (await entityText(state, name, position, open)).text.replace(TEXT_DECLARATION, "");
    last = match.index + reference.length;
  }
  return result + value.slice(last);
}

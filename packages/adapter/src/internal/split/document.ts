/** The document that is being made: adding to it, ending it and beginning the next one. */

import type { XmlSlice } from "../../types.js";
import { XmlParseError } from "../errors.js";
import type { Place, SplitState } from "./state.js";

export function errorAt({ line, column }: Place, reason: string): XmlParseError {
  return new XmlParseError(`${reason} (line ${line}, column ${column})`);
}

/** Throws when a document of `size` characters is too long, with the names that are counted. */
export function checkSize(state: SplitState, size: number = state.size): void {
  // Not `>`, so that a limit that is not a number is not the same as none.
  if (!(size + state.namesSize <= state.maxDocumentSize)) {
    // The place where it begins: how far it was read depends on the chunks.
    throw errorAt(
      state.startPlace,
      `the document has more characters than maxDocumentSize allows, ${state.maxDocumentSize}`,
    );
  }
}

function lineBreakFrom(text: string, from: number): number {
  const index = text.indexOf("\n", from);
  return index === -1 ? Infinity : index;
}

/** Adds text that has arrived to what is not taken yet. */
export function addText(state: SplitState, text: string): void {
  state.text = state.text.slice(state.at) + text;
  state.at = 0;
  // Remembered, since looking for it at each tag takes long in a long line.
  state.lineBreak = lineBreakFrom(state.text, 0);
}

/** Moves the text up to `end` into the document. */
export function take(state: SplitState, end: number): void {
  const { text, at } = state;
  if (end === at) {
    return;
  }
  state.pieces.push(at === 0 && end === text.length ? text : text.slice(at, end));
  state.size += end - at;
  state.at = end;
  state.column += end - at;
  while (state.lineBreak < end) {
    state.line++;
    state.column = end - state.lineBreak;
    state.lineBreak = lineBreakFrom(text, state.lineBreak + 1);
  }
  checkSize(state);
}

/** What was added to the document since a place in `pieces`. */
export function textSince({ pieces }: SplitState, index: number): string {
  return pieces.slice(index).join("");
}

/** Whether a new document begins before the start tag that comes next. */
export function isFull({ containers, size, bodyIndex, batchSize }: SplitState): boolean {
  const parent = containers.at(-1);
  return (
    parent !== undefined &&
    size - bodyIndex >= batchSize &&
    // What is kept at the start is repeated as a whole, so it stays together.
    !(parent.atStart && parent.kept > 0)
  );
}

/** The document as it is now, with the end tags that are missing. */
export function endDocument(state: SplitState): XmlSlice {
  const { pieces, containers, continued, startPlace, bodyIndex } = state;
  let ends = "";
  for (const { tagName } of containers) {
    ends = `</${tagName}>${ends}`;
  }
  checkSize(state, state.size + ends.length);
  const xml = pieces.join("") + ends;
  return { xml, continued, ...startPlace, bodyIndex };
}

/** Begins the next document with what is repeated: the DOCTYPE and the containers that go on. */
export function beginDocument(state: SplitState): void {
  const { doctype, containers } = state;
  const repeated = [doctype, ...containers.map(({ tag, lead }) => tag + lead)].join("");
  state.pieces = [repeated];
  state.size = repeated.length;
  state.bodyIndex = repeated.length;
  state.startPlace = { line: state.line, column: state.column };
  state.continued = containers.map(({ start, kept, counts }) => ({
    name: start.name,
    kept,
    before: new Map(counts),
  }));
  checkSize(state);
}

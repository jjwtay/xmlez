/** Text of a DTD, and where in which file a part of it is. */

import { DtdError } from "../error.js";

/** A file, or the text of a parameter entity. */
export interface DtdText {
  readonly text: string;
  /** The file, or the one that the entity is declared in: other files are relative to it. */
  readonly location: string;
  /** Where the entity is referred to, when its text is not a file. */
  readonly referredAt?: TextPosition;
}

export interface TextPosition {
  readonly source: DtdText;
  readonly offset: number;
}

/** Stops with an error at a position; in the text of an entity, at the reference to it. */
export function fail(message: string, position: TextPosition): never {
  let { source, offset } = position;
  while (source.referredAt !== undefined) {
    ({ source, offset } = source.referredAt);
  }
  const lines = source.text.slice(0, offset).split("\n");
  throw new DtdError(message, source.location, lines.length, (lines.at(-1)?.length ?? 0) + 1);
}

/** The start of a text, for a message. */
export function excerpt(text: string): string {
  const line = text.trim().replaceAll(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

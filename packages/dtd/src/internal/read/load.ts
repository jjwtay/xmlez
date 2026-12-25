/** Loads the files of a DTD, and resolves the locations that they refer to. */

import type { ReadState } from "./state.js";

const URL_LOCATION = /^[a-z][a-z\d+.-]*:\/\//i;
/** A URL or URN, or an absolute path, also of Windows. */
const ABSOLUTE = /^(?:[a-z][a-z\d+.-]*:|[/\\])/i;

/** The location that a file refers to: relative to its own, unless it is absolute. */
export function resolveLocation(location: string, base: string): string {
  if (URL_LOCATION.test(base)) {
    return new URL(location, base).href;
  }
  if (ABSOLUTE.test(location)) {
    return location;
  }
  const parts = base.split(/[/\\]/).slice(0, -1);
  for (const part of location.split("/")) {
    if (part === ".." && parts.length > 0 && parts.at(-1) !== ".." && parts.at(-1) !== "") {
      parts.pop();
    } else if (part !== ".") {
      parts.push(part);
    }
  }
  return parts.join("/");
}

/** The text of a file, with the line breaks that XML makes of others. */
export async function loadText(state: ReadState, location: string): Promise<string> {
  const text = await state.load(location);
  return text.replace(/^\uFEFF/, "").replaceAll(/\r\n?/g, "\n");
}

/** What went wrong with loading a file, for a message. */
export function loadFailure(location: string, error: unknown): string {
  return `Could not load "${location}": ${error instanceof Error ? error.message : String(error)}`;
}

/** Finds the tags in text that arrives in chunks, and moves it into the document. */

import { take } from "./document.js";
import type { Mode, SplitState } from "./state.js";

/** What was found: a start tag comes next, or something has just ended. */
export type Token = "start" | "startTag" | "emptyTag" | "endTag" | "doctype" | "other";

/** What begins with `<`, apart from start tags: the longest first where one begins like another. */
const KINDS = [
  { opening: "</", mode: "endTag", until: ">" },
  { opening: "<?", mode: "other", until: "?>" },
  { opening: "<!--", mode: "other", until: "-->" },
  { opening: "<![CDATA[", mode: "other", until: "]]>" },
  { opening: "<!DOCTYPE", mode: "doctype", until: "" },
  // Anything else is not valid here, which the adapter finds.
  { opening: "<!", mode: "other", until: ">" },
] as const;

const IN_START_TAG = /["'>]/g;
const IN_DOCTYPE = /["'[\]>]|<!--|<\?/g;
const DOCTYPE_COMMENTS: Readonly<Record<string, string>> = { "<!--": "-->", "<?": "?>" };

/** Where `pattern` is found next, and what. */
function find(
  { text, at }: SplitState,
  pattern: RegExp,
): { end: number; found: string } | undefined {
  pattern.lastIndex = at;
  const found = pattern.exec(text)?.[0];
  return found === undefined ? undefined : { end: pattern.lastIndex, found };
}

/** Takes the rest of the text, but for `left` characters that may be the start of something. */
function takeRest(state: SplitState, left = 0): void {
  take(state, Math.max(state.at, state.text.length - left));
}

/** Takes the text up to the end of `until`; false when it has not arrived. */
function takeUntil(state: SplitState, until: string): boolean {
  const index = state.text.indexOf(until, state.at);
  if (index === -1) {
    takeRest(state, until.length - 1);
    return false;
  }
  take(state, index + until.length);
  return true;
}

/** Remembers where a tag begins, and takes the characters that open it. */
function open(state: SplitState, mode: Mode, until: string, length: number): Mode {
  state.tagIndex = state.pieces.length;
  state.tagPlace = { line: state.line, column: state.column };
  state.mode = mode;
  state.until = until;
  state.slash = false;
  state.subset = false;
  take(state, state.at + length);
  return mode;
}

/** Takes text up to the next `<`, and finds what begins there; `undefined` when more has to arrive. */
function openNext(state: SplitState): Mode | undefined {
  const index = state.text.indexOf("<", state.at);
  if (index === -1) {
    takeRest(state);
    return undefined;
  }
  take(state, index);
  const { text } = state;
  if (index + 1 === text.length) {
    return undefined;
  }
  const next = text[index + 1];
  if (next !== "/" && next !== "?" && next !== "!") {
    state.mode = "start";
    return state.mode;
  }
  const rest = text.length - index;
  for (const { opening, mode, until } of KINDS) {
    if (text.startsWith(opening, index)) {
      return open(state, mode, until, opening.length);
    }
    if (rest < opening.length && opening.startsWith(text.slice(index))) {
      return undefined;
    }
  }
  return undefined;
}

/** Takes a start tag up to its end, over quoted values. */
function closeStartTag(state: SplitState): Token | undefined {
  while (state.at < state.text.length) {
    if (state.until !== "") {
      if (!takeUntil(state, state.until)) {
        return undefined;
      }
      state.until = "";
      state.slash = false;
      continue;
    }
    const next = find(state, IN_START_TAG);
    const end = next?.end ?? state.text.length;
    // The character before what was found, which can be in the chunk before.
    const last = next === undefined ? end - 1 : end - 2;
    if (last >= state.at) {
      state.slash = state.text[last] === "/";
    }
    take(state, end);
    if (next?.found === ">") {
      return state.slash ? "emptyTag" : "startTag";
    }
    state.until = next?.found ?? "";
  }
  return undefined;
}

/** Takes a DOCTYPE up to its end, over the declarations, comments and quoted values in it. */
function closeDoctype(state: SplitState): Token | undefined {
  for (;;) {
    if (state.until !== "") {
      if (!takeUntil(state, state.until)) {
        return undefined;
      }
      state.until = "";
    }
    const next = find(state, IN_DOCTYPE);
    if (next === undefined) {
      // The start of a comment may be there in part.
      const begun = state.text.slice(state.at).match(/<(?:!-?)?$/)?.[0].length ?? 0;
      takeRest(state, begun);
      return undefined;
    }
    take(state, next.end);
    if (next.found === "[" || next.found === "]") {
      state.subset = next.found === "[";
    } else if (next.found !== ">") {
      state.until = DOCTYPE_COMMENTS[next.found] ?? next.found;
    } else if (!state.subset) {
      return "doctype";
    }
  }
}

function closeCurrent(state: SplitState): Token | undefined {
  switch (state.mode) {
    case "startTag":
      return closeStartTag(state);
    case "doctype":
      return closeDoctype(state);
    default:
      return takeUntil(state, state.until)
        ? state.mode === "endTag"
          ? "endTag"
          : "other"
        : undefined;
  }
}

/** The next thing in the text that has arrived; `undefined` when more is needed. */
export function nextToken(state: SplitState): Token | undefined {
  if (state.mode === "text") {
    const mode = openNext(state);
    if (mode === undefined || mode === "start") {
      return mode;
    }
  } else if (state.mode === "start") {
    open(state, "startTag", "", "<".length);
  }
  const token = closeCurrent(state);
  if (token !== undefined) {
    state.mode = "text";
  }
  return token;
}

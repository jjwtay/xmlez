/** Reads the content model of `<!ELEMENT …>`. */

import type { ContentModel, Group, Occurs, Particle } from "../dtd.js";
import { isName } from "./names.js";

const TOKEN = /[(),|?*+]|[^\s(),|?*+]+/g;
/** Deeper than any real one, and safe for recursion. */
const MAX_DEPTH = 500;

interface Tokens {
  readonly all: readonly string[];
  next: number;
}

function readOccurs(tokens: Tokens): Occurs {
  const token = tokens.all[tokens.next];
  if (token === "?" || token === "*" || token === "+") {
    tokens.next += 1;
    return token;
  }
  return "";
}

/** Reads a group after its `(`, or nothing when it cannot be read. */
function readGroup(tokens: Tokens, depth: number): Group | undefined {
  const items: Particle[] = [];
  let separator: string | undefined;
  if (depth > MAX_DEPTH) {
    return undefined;
  }
  while (true) {
    const token = tokens.all[tokens.next++] ?? "";
    const item =
      token === "("
        ? readGroup(tokens, depth + 1)
        : isName(token)
          ? { element: token, occurs: readOccurs(tokens) }
          : undefined;
    const after = tokens.all[tokens.next++];
    if (item === undefined || (after !== ")" && after !== (separator ?? after))) {
      return undefined;
    }
    items.push(item);
    if (after === ")") {
      return { separator: separator === "|" ? "|" : ",", items, occurs: readOccurs(tokens) };
    }
    if (after !== "," && after !== "|") {
      return undefined;
    }
    separator = after;
  }
}

/** Reads `(#PCDATA)` or `(#PCDATA | a | b)*`. */
function readMixed(tokens: readonly string[]): ContentModel | undefined {
  const end = tokens.lastIndexOf(")");
  const rest = tokens.slice(2, end);
  const elements = rest.filter((_, index) => index % 2 === 1);
  const after = tokens.slice(end + 1).join(" ");
  return rest.length % 2 === 0 &&
    rest.every((token, index) => (index % 2 === 0 ? token === "|" : isName(token))) &&
    (after === "*" || (after === "" && elements.length === 0))
    ? { kind: "mixed", elements }
    : undefined;
}

/** Reads a content model, without entities; `undefined` when it is not one. */
export function readContentModel(text: string): ContentModel | undefined {
  if (text === "EMPTY" || text === "ANY") {
    return { kind: text === "EMPTY" ? "empty" : "any" };
  }
  const all = text.match(TOKEN) ?? [];
  if (all[0] !== "(") {
    return undefined;
  }
  if (all[1] === "#PCDATA") {
    return readMixed(all);
  }
  const tokens: Tokens = { all, next: 1 };
  const group = readGroup(tokens, 0);
  return group === undefined || tokens.next < all.length ? undefined : { kind: "children", group };
}

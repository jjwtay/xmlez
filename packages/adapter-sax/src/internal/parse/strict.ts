/** Finds what `sax` reads although it is not well-formed, in documents that may have it. */

import { type Entities, isKnownEntity } from "./entities.js";
import { failAt } from "./errors.js";

/** White space that sax skips. It is allowed in CDATA and comments. */
const SPACE_IN_MARKUP = /<\/?[ \t\r\n]/;

/** References that sax reads in any case, such as `&AMP;`, `&É;` and `&#X41;`. */
const CAPITAL_IN_REFERENCE = /&(?:#X|[^\s;&<"'#]*\p{Changes_When_Lowercased})/u;

/** Comments, CDATA, instructions and tags, which have no text, and `]]>` anywhere else. */
const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(?:"[^"]*"|'[^']*'|[^>"'])*>|\]\]>/g;

const REFERENCE = /&([^;]*);/g;
const CHARACTER_REFERENCE = /^#(?:\d+|x[\da-fA-F]+)$/;

/** Whether `xml` may have one of the mistakes. Fast, and also true for some that have none. */
export function needsStrictCheck(xml: string): boolean {
  return SPACE_IN_MARKUP.test(xml) || CAPITAL_IN_REFERENCE.test(xml);
}

/** Throws at the first of these mistakes from `start`, which is after the DOCTYPE. */
export function checkStrictly(xml: string, start: number, entities: Entities): void {
  let last = start;
  TOKEN.lastIndex = start;
  for (let match = TOKEN.exec(xml); match !== null; match = TOKEN.exec(xml)) {
    const [token] = match;
    if (token === "]]>") failAt(xml, match.index, '"]]>" in text');
    if (SPACE_IN_MARKUP.exec(token)?.index === 0) {
      failAt(xml, match.index, 'White space after "<" or "</"');
    }
    checkReferences(xml, last, match.index, entities);
    last = match.index + token.length;
    if (!/^<[!?]/.test(token)) checkReferences(xml, match.index, last, entities);
  }
}

/** Throws at the first reference between two indexes that is not declared in the same case. */
function checkReferences(xml: string, from: number, to: number, entities: Entities): void {
  for (const match of xml.slice(from, to).matchAll(REFERENCE)) {
    const [reference, name = ""] = match;
    if (!CHARACTER_REFERENCE.test(name) && !isKnownEntity(name, entities)) {
      failAt(xml, from + match.index, `Unknown entity ${reference}`);
    }
  }
}

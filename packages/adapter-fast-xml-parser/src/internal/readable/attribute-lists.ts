/** Blanks the well-formed declarations of attributes in a DOCTYPE, `<!ATTLIST …>`. */

import { blank } from "./blank.js";
import { NAME, NAME_TOKEN } from "./names.js";
import { SKIPPED } from "./skipped.js";

const SPACE = String.raw`[ \t\r\n]`;

/** The pattern of a list of values, such as `(x | y)`. */
function listOf(value: string): string {
  const spaced = `${SPACE}*${value}${SPACE}*`;
  return String.raw`\(${spaced}(?:\|${spaced})*\)`;
}

const TYPE = `(?:CDATA|IDREFS?|ID|ENTITY|ENTITIES|NMTOKENS?|NOTATION${SPACE}+${listOf(NAME)}|${listOf(NAME_TOKEN)})`;
const DEFAULT = `(?:#REQUIRED|#IMPLIED|(?:#FIXED${SPACE}+)?(?:"[^<"]*"|'[^<']*'))`;
const ATTRIBUTE = `${SPACE}+${NAME}${SPACE}+${TYPE}${SPACE}+${DEFAULT}`;
const ATTRIBUTE_LIST = `<!ATTLIST${SPACE}+${NAME}(?:${ATTRIBUTE})*${SPACE}*>`;

/** A comment or an instruction, or all that follows when it does not end. */
const REMARK = String.raw`<!--(?:[\s\S]*?-->|[\s\S]*)|<\?(?:[\s\S]*?\?>|[\s\S]*)`;

/**
 * Any other declaration, as a whole: an `<!ATTLIST>` inside of one is a mistake
 * that has to be reported. Without its `>`, and up to the end after a quote
 * that is not closed, so that many of them take no longer.
 */
const DECLARATION = String.raw`<!(?!DOCTYPE)\w+(?:${REMARK}|"[^"]*"|'[^']*'|[^>"'])*(?:["'][\s\S]*)?`;

const PATTERN = new RegExp(`(${ATTRIBUTE_LIST})|${SKIPPED}|${DECLARATION}`, "gu");

/**
 * `doctype` without the declarations of attributes that are well-formed. The
 * others stay, to be reported.
 */
export function withoutAttributeLists(doctype: string): string {
  return doctype.replaceAll(PATTERN, (found, list: string | undefined) =>
    list === undefined ? found : blank(list),
  );
}

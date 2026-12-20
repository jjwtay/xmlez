/** Checks XML names. */

import type { Node } from "typescript/ast";
import type { Extraction } from "./state.js";

/** `NameStartChar` and `NameChar` of the XML `Name` production, without the colon. */
const NAME_START =
  "A-Z_a-z\\u{C0}-\\u{D6}\\u{D8}-\\u{F6}\\u{F8}-\\u{2FF}\\u{370}-\\u{37D}\\u{37F}-\\u{1FFF}" +
  "\\u{200C}\\u{200D}\\u{2070}-\\u{218F}\\u{2C00}-\\u{2FEF}\\u{3001}-\\u{D7FF}" +
  "\\u{F900}-\\u{FDCF}\\u{FDF0}-\\u{FFFD}\\u{10000}-\\u{EFFFF}";

const NAME_REST = `${NAME_START}\\-.0-9\\u{B7}\\u{300}-\\u{36F}\\u{203F}\\u{2040}`;

const NCNAME_SOURCE = `[${NAME_START}][${NAME_REST}]*`;

/** An XML `QName`: a name with at most one prefix. */
const XML_NAME = new RegExp(`^${NCNAME_SOURCE}(?::${NCNAME_SOURCE})?$`, "u");

export const NCNAME = new RegExp(`^${NCNAME_SOURCE}$`, "u");

export function validName(state: Extraction, name: string, node: Node): boolean {
  if (XML_NAME.test(name)) {
    return true;
  }
  state.report(node, `Invalid XML name "${name}"`);
  return false;
}

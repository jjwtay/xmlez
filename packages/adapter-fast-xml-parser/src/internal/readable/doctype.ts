/** Changes what the packages do not read in a well-formed DOCTYPE. */

import { withoutAttributeLists } from "./attribute-lists.js";
import { blank } from "./blank.js";
import { doctypeEnd, doctypeStart } from "./bounds.js";
import { SKIPPED } from "./skipped.js";

/** A parameter entity reference, `%name;`. */
const PARAMETER_REFERENCE = /%[A-Za-z_:][\w.:-]*;/;

/**
 * A parameter entity declaration, `<!ENTITY % name "value">`, a reference to
 * one, or what is skipped. Without a `<` in the declaration, one that does not
 * end stops at the next, so that many of them take no longer.
 */
const PARAMETER_ENTITY = new RegExp(
  String.raw`<!ENTITY\s+%(?:"[^"]*"|'[^']*'|[^<>"'])*>|${PARAMETER_REFERENCE.source}|${SKIPPED}`,
  "g",
);

/** `#FIXED` before the default of an attribute, or what is skipped. */
const FIXED = new RegExp(String.raw`#FIXED(?=\s)|${SKIPPED}`, "g");

/** The declaration of attributes, or what is skipped. */
const ATTRIBUTE_LIST = new RegExp(
  String.raw`<!ATTLIST(?:"[^"]*"|'[^']*'|[^<>"'])*>|${SKIPPED}`,
  "g",
);

/** `doctype` without parameter entities, or as it is when it refers to one, to be reported. */
function withoutParameterEntities(doctype: string): string {
  let isReferenced = false;
  const result = doctype.replaceAll(PARAMETER_ENTITY, (found) => {
    if (found.startsWith("<!ENTITY")) return blank(found);
    // In the value of an entity, a reference is not allowed either.
    if (!found.startsWith("<") && PARAMETER_REFERENCE.test(found)) isReferenced = true;
    return found;
  });
  return isReferenced ? doctype : result;
}

/** `doctype` with attributes that are `#FIXED` as ones with a plain default. */
function withoutFixed(doctype: string): string {
  return doctype.replaceAll(FIXED, (found) => (found === "#FIXED" ? blank(found) : found));
}

/** `doctype` with a space for each `>` in the default of an attribute. */
function withPlainDefaults(doctype: string): string {
  return doctype.replaceAll(ATTRIBUTE_LIST, (found) =>
    found.startsWith("<!ATTLIST")
      ? found.replaceAll(/"[^"]*"|'[^']*'/g, (value) => value.replaceAll(">", " "))
      : found,
  );
}

/** A document as fast-xml-parser and as fast-xml-validator can read it. */
export interface Readable {
  readonly toParse: string;
  readonly toValidate: string;
}

/**
 * Works around what fast-xml-parser (5.12) and fast-xml-validator (1.4) reject
 * or read wrongly in a well-formed DOCTYPE:
 *
 * - Neither reads parameter entities, so declarations of unused ones are
 *   blanked.
 * - fast-xml-validator reads only one attribute in an `<!ATTLIST>`, and no list
 *   of values. For validation only, the well-formed ones are blanked.
 * - fast-xml-validator rejects `#FIXED "value"` attribute defaults. For
 *   validation only, they become plain defaults in the ones that are left, so
 *   that the error is about something else.
 * - fast-xml-parser ends an `<!ATTLIST>` at a `>` in a default, and then takes
 *   the next declaration for the root. It does not use defaults, so for
 *   parsing only, each `>` in one is blanked.
 */
export function withReadableDoctype(xml: string): Readable {
  const start = doctypeStart(xml);
  const end = start === -1 ? -1 : doctypeEnd(xml, start);
  if (end === -1) return { toParse: xml, toValidate: xml };
  const doctype = xml.slice(start, end);
  const declarations = withoutParameterEntities(doctype);
  const inPlace = (text: string): string =>
    text === doctype ? xml : xml.slice(0, start) + text + xml.slice(end);
  return {
    toParse: inPlace(withPlainDefaults(declarations)),
    toValidate: inPlace(withoutFixed(withoutAttributeLists(declarations))),
  };
}

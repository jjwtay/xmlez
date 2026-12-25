/** Prepares a document for the packages, which do not read all that is well-formed. */

import { withReadableDoctype, type Readable } from "./readable/doctype.js";
import { withPlainInstructions } from "./readable/instructions.js";

/**
 * `xml` in a form that fast-xml-parser and fast-xml-validator read, with the
 * same content, and errors at the same lines and columns.
 */
export function readable(xml: string): Readable {
  return withReadableDoctype(withPlainInstructions(xml));
}

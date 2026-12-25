/** The adapter: `parse` with sax, and `serialize` of `@xmlez/adapter`. */

import { serializeXml, type XmlAdapter } from "@xmlez/adapter";

import { parseXml } from "./parse.js";

/**
 * Creates an {@link XmlAdapter} that parses with `sax`. It works in Node.js,
 * web pages and web workers.
 *
 * @returns An adapter. It keeps nothing between documents, so one is enough.
 * @example
 * ```ts
 * const adapter = createSaxAdapter();
 * adapter.parse('<note id="1">Hi</note>');
 * // [{ note: [{ "#text": "Hi" }], ":@": { "@_id": "1" } }]
 * ```
 */
export function createSaxAdapter(): XmlAdapter {
  return { parse: parseXml, serialize: serializeXml };
}

/**
 * An adapter backed by `sax`, to pass to generated parsers and builders.
 *
 * @example
 * ```ts
 * const book = parseBook(xml, saxAdapter);
 * ```
 */
export const saxAdapter: XmlAdapter = createSaxAdapter();

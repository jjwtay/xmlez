/** Cuts a large document into small ones that are complete. */

import type { SplitXmlOptions, XmlInput, XmlSlice } from "../types.js";
import { createChunkDecoder } from "./split/decode.js";
import {
  addText,
  beginDocument,
  endDocument,
  errorAt,
  isFull,
  textSince,
} from "./split/document.js";
import { onEndTag, onStartTag } from "./split/elements.js";
import { entitiesOf } from "./split/entities.js";
import { chunksOf } from "./split/input.js";
import { nextToken } from "./split/scan.js";
import { createSplitState, type SplitState } from "./split/state.js";

/** Before a start tag: ends the document there when it is full. */
function* beforeStartTag(state: SplitState): Generator<XmlSlice, void, undefined> {
  if (state.hasRoot && state.containers.length === 0 && state.element === undefined) {
    throw errorAt(state, "expected the end of the document after the root element");
  }
  if (state.element === undefined && isFull(state)) {
    yield endDocument(state);
    beginDocument(state);
  }
}

/** The documents that end in the text that has arrived. */
function* readText(state: SplitState, text: string): Generator<XmlSlice, void, undefined> {
  addText(state, text);
  for (let token = nextToken(state); token !== undefined; token = nextToken(state)) {
    switch (token) {
      case "start":
        yield* beforeStartTag(state);
        break;
      case "startTag":
      case "emptyTag":
        onStartTag(state, token === "emptyTag");
        break;
      case "endTag":
        onEndTag(state);
        break;
      case "doctype":
        // Another one is not valid, which the adapter finds.
        if (!state.hasRoot && state.doctype === "") {
          state.doctype = textSince(state, state.tagIndex);
          state.entities = entitiesOf(state.doctype);
        }
        break;
      case "other":
        break;
    }
  }
}

/** The last document. */
function endSource(state: SplitState): XmlSlice {
  if (!state.hasRoot) {
    throw errorAt(state, "expected a root element");
  }
  const isInside = state.containers.length > 0 || state.element !== undefined;
  if (isInside || state.mode !== "text" || state.at < state.text.length) {
    throw errorAt(state, "the document is cut off");
  }
  return endDocument(state);
}

/**
 * Cuts a large document into small ones that are complete, while it is read. So
 * every adapter and every generated parse function can read a document that is
 * too large for the memory as a whole.
 *
 * - Each document is a slice of the source, in its order. In front of it are the
 *   DOCTYPE, the start tags of the containers that go on, and what was kept at
 *   their start; after it are the end tags that are missing.
 * - A document ends before the first start tag after `batchSize` characters of
 *   new content, and never before the root, nor between the kept elements at the
 *   start of a container and what follows them. So a source that is not longer
 *   gives one document, and so does a root that is not entered.
 * - A document can end between the start tag of a container and its first child.
 * - The first document has everything that is before the root.
 * - Bytes are decoded by the byte order mark or the XML declaration, and
 *   otherwise as UTF-8. As in the `text()` of a `Response`, what is not valid in
 *   the encoding becomes U+FFFD.
 * - The memory that is needed depends on the longest document, and not on the
 *   length of the source.
 * - A stream is cancelled when the caller stops early or an error is thrown.
 *
 * @param input - The source: a stream, or chunks of text or bytes.
 * @param options - Which elements are containers and parts, and how long a document is.
 * @returns The documents, each made when it is asked for.
 * @throws {@link XmlParseError} when the source is cut off, has a wrong end tag
 *   between the containers, an entity in a namespace declaration that cannot be
 *   resolved, an encoding that is not known, or a document that is longer than
 *   `maxDocumentSize`. The documents before it have been given out by then. What
 *   is wrong inside of a part is found by the adapter.
 *
 * @example
 * ```ts
 * const response = await fetch("https://example.com/collection.xml");
 * const documents = splitXml(response.body ?? [], {
 *   roleOf: ({ name }, parents) =>
 *     parents.length === 0 ? "enter" : name === "{urn:c}member" ? "part" : "keep",
 * });
 * for await (const { xml } of documents) {
 *   const { member } = parseCollection(xml, adapter);
 * }
 * ```
 */
export async function* splitXml(
  input: XmlInput,
  options: SplitXmlOptions,
): AsyncGenerator<XmlSlice, void, undefined> {
  const state = createSplitState(options);
  const decoder = createChunkDecoder();
  for await (const chunk of chunksOf(input)) {
    yield* readText(state, decoder.push(chunk));
  }
  yield* readText(state, decoder.end());
  yield endSource(state);
}

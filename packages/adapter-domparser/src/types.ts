/**
 * Minimal structural views of the DOM, so this package needs neither the
 * `dom` lib nor a particular DOM implementation. Browser DOMs and
 * spec-compliant implementations such as `@xmldom/xmldom` satisfy them.
 */

/** The parts of a DOM `NodeList` (or `NamedNodeMap`) the adapter reads. */
export interface DomNodeListLike<T> {
  readonly length: number;
  item(index: number): T | null;
}

/** The parts of a DOM `Node` the adapter reads. */
export interface DomNodeLike {
  /** The DOM node type: 1 for elements, 3 for text, 4 for CDATA … */
  readonly nodeType: number;
  readonly nodeName: string;
  readonly nodeValue: string | null;
  readonly textContent: string | null;
  readonly childNodes: DomNodeListLike<DomNodeLike>;
}

/** The parts of a DOM `Attr` the adapter reads. */
export interface DomAttrLike {
  /** The qualified name, such as `xml:lang`. */
  readonly name: string;
  readonly value: string;
}

/** The parts of a DOM `Element` the adapter reads. */
export interface DomElementLike extends DomNodeLike {
  /** Used to recognize a browser's `<parsererror>` element. */
  readonly namespaceURI: string | null;
  readonly attributes: DomNodeListLike<DomAttrLike>;
}

/** The parts of a DOM `Document` the adapter reads. */
export interface DomDocumentLike extends DomNodeLike {
  readonly documentElement: DomElementLike | null;
}

/** A `DOMParser` instance: anything that parses a string into a document. */
export interface DomParserLike {
  /** Called with the mime type `"application/xml"`. */
  parseFromString(source: string, mimeType: string): DomDocumentLike;
}

/** A `DOMParser` class, such as the browser's or `@xmldom/xmldom`'s. */
export type DomParserConstructor = new () => DomParserLike;

/** Options for {@link createDomParserAdapter}. */
export interface DomParserAdapterOptions {
  /** The DOMParser to use. Defaults to `globalThis.DOMParser`, looked up on each parse. */
  readonly DOMParser?: DomParserConstructor;
}

/**
 * Minimal structural views of the DOM, so this package needs neither the
 * `dom` lib nor a particular DOM implementation. Browser DOMs and
 * spec-compliant implementations such as `@xmldom/xmldom` satisfy them.
 */
export interface DomNodeListLike<T> {
  readonly length: number;
  item(index: number): T | null;
}

export interface DomNodeLike {
  readonly nodeType: number;
  readonly nodeName: string;
  readonly nodeValue: string | null;
  readonly textContent: string | null;
  readonly childNodes: DomNodeListLike<DomNodeLike>;
}

export interface DomAttrLike {
  readonly name: string;
  readonly value: string;
}

export interface DomElementLike extends DomNodeLike {
  readonly namespaceURI: string | null;
  readonly attributes: DomNodeListLike<DomAttrLike>;
}

export interface DomDocumentLike extends DomNodeLike {
  readonly documentElement: DomElementLike | null;
}

export interface DomParserLike {
  parseFromString(source: string, mimeType: string): DomDocumentLike;
}

export type DomParserConstructor = new () => DomParserLike;

export interface DomParserAdapterOptions {
  /** The DOMParser to use. Defaults to `globalThis.DOMParser`, looked up on each parse. */
  readonly DOMParser?: DomParserConstructor;
}

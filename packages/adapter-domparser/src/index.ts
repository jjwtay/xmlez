/**
 * Public API entry point for @xmlez/adapter-domparser. Re-exports only.
 */
export { createDomParserAdapter, domParserAdapter } from "./internal/adapter.js";
export type {
  DomAttrLike,
  DomDocumentLike,
  DomElementLike,
  DomNodeLike,
  DomNodeListLike,
  DomParserAdapterOptions,
  DomParserConstructor,
  DomParserLike,
} from "./types.js";

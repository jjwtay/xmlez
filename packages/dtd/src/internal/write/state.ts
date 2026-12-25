/** What is known while the schema documents are made. */

import type { AttributeType, Dtd } from "../dtd.js";
import type { TextPosition } from "../read/text.js";
import { expandName, schemaPrefixes, type ExpandedName, type Namespaces } from "./namespaces.js";
import type { XmlElement } from "./print.js";

/** The parts of the schema document of one namespace. */
export interface DocumentParts {
  readonly namespace: string;
  /** The other namespaces that it refers to. */
  readonly uses: Set<string>;
  /** Global attributes, by their local name. */
  readonly attributes: Map<string, AttributeType>;
  readonly elements: XmlElement[];
}

export interface WriteState {
  readonly dtd: Dtd;
  readonly namespaces: Namespaces;
  readonly prefixes: ReadonlyMap<string, string>;
  /** The documents by namespace; the first is that of the target namespace. */
  readonly documents: Map<string, DocumentParts>;
  /** Elements that are used and not declared, and where they are first used. */
  readonly undeclared: Map<string, TextPosition>;
}

/** The document of a namespace, which is made when it is first asked for. */
export function documentOf(state: WriteState, namespace: string): DocumentParts {
  let document = state.documents.get(namespace);
  if (document === undefined) {
    document = { namespace, uses: new Set(), attributes: new Map(), elements: [] };
    state.documents.set(namespace, document);
  }
  return document;
}

export function createWriteState(dtd: Dtd, namespaces: Namespaces): WriteState {
  const state: WriteState = {
    dtd,
    namespaces,
    prefixes: schemaPrefixes(namespaces),
    documents: new Map(),
    undeclared: new Map(),
  };
  documentOf(state, namespaces.target);
  return state;
}

/** Writes a reference from a document to a global element or attribute. */
export function reference(
  state: WriteState,
  from: DocumentParts,
  { namespace, local }: ExpandedName,
): string {
  if (namespace !== from.namespace) {
    from.uses.add(namespace);
    documentOf(state, namespace);
  }
  return namespace === "" ? local : `${state.prefixes.get(namespace) ?? ""}:${local}`;
}

/** {@link expandName} for the namespaces of the state. */
export function expanded(state: WriteState, name: string, position: TextPosition): ExpandedName {
  return expandName(state.namespaces, name, position);
}

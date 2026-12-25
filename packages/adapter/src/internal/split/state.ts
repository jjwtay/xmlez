/** The state of one run of `splitXml`. */

import type { SplitXmlOptions, XmlContinued, XmlStart } from "../../types.js";
import { DOCUMENT_SCOPE, type Scope } from "../scope.js";
import type { Entities } from "./entities.js";

/** An element that was entered and has not ended. */
export interface Container {
  readonly start: XmlStart;
  /** The name as written, which its end tag has to have. */
  readonly tagName: string;
  /** Its start tag as written. */
  readonly tag: string;
  readonly scope: Scope;
  /** The kept elements at its start, as written. */
  lead: string;
  kept: number;
  /** Whether a kept element would still be at its start. */
  atStart: boolean;
  /** How many elements directly in it have ended, by name, without those at its start. */
  readonly counts: Map<string, number>;
  /** The characters of the names in `counts`. */
  namesSize: number;
}

/** A place in the source, from 1. */
export interface Place {
  readonly line: number;
  readonly column: number;
}

/** What the scanner is in the middle of. `"start"` is before a start tag, of which nothing is taken yet. */
export type Mode = "text" | "start" | "startTag" | "endTag" | "doctype" | "other";

export interface SplitState {
  readonly roleOf: SplitXmlOptions["roleOf"];
  readonly batchSize: number;
  readonly maxDocumentSize: number;

  /** The text that has arrived, and where the rest that is not taken begins. */
  text: string;
  at: number;
  /** Where the next line break is in `text`, from `at`; `Infinity` when there is none. */
  lineBreak: number;
  mode: Mode;
  /** In a tag or DOCTYPE: what ends the quoted value or comment there. In `"other"`: what ends it. */
  until: string;
  /** In a start tag: whether the last character was a slash. */
  slash: boolean;
  /** In a DOCTYPE: whether it is between the brackets. */
  subset: boolean;

  /** The document that is being made, and its length. */
  pieces: string[];
  size: number;
  bodyIndex: number;
  /** Where the next character is in the source, and where the new content of the document begins. */
  line: number;
  column: number;
  startPlace: Place;
  continued: readonly XmlContinued[];

  /** Where the current tag, and the current part or kept element, begin in `pieces`. */
  tagIndex: number;
  tagPlace: Place;
  elementIndex: number;

  doctype: string;
  entities: Entities;
  readonly containers: Container[];
  /** The starts of `containers`, for `roleOf`. */
  readonly parents: XmlStart[];
  /** The characters of the names in all `containers`. */
  namesSize: number;
  /** The part or kept element that is being read, and how many elements are open in it, with itself. */
  element: { readonly name: string; readonly role: "part" | "keep" } | undefined;
  depth: number;
  /** Whether the root has begun. */
  hasRoot: boolean;
}

export function createSplitState({
  roleOf,
  batchSize = 65_536,
  maxDocumentSize = Infinity,
}: SplitXmlOptions): SplitState {
  return {
    roleOf,
    batchSize,
    maxDocumentSize,
    text: "",
    at: 0,
    lineBreak: Infinity,
    mode: "text",
    until: "",
    slash: false,
    subset: false,
    pieces: [],
    size: 0,
    bodyIndex: 0,
    line: 1,
    column: 1,
    startPlace: { line: 1, column: 1 },
    continued: [],
    tagIndex: 0,
    tagPlace: { line: 1, column: 1 },
    elementIndex: 0,
    doctype: "",
    entities: new Map(),
    containers: [],
    parents: [],
    namesSize: 0,
    element: undefined,
    depth: 0,
    hasRoot: false,
  };
}

/** The scope of what is directly in the innermost container. */
export function currentScope(state: SplitState): Scope {
  return state.containers.at(-1)?.scope ?? DOCUMENT_SCOPE;
}

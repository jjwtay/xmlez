/** What the emitters need to know about the other types. */

import type { TypeModel } from "../model.js";

export interface EmitContext {
  readonly types: ReadonlyMap<string, TypeModel>;
  readonly typeRef: (typeName: string) => string;
  /** The constants for the full names that readers compare, by name. */
  readonly names: Map<string, string>;
  /** Whether there are namespaces, so that a caller can choose their prefixes. */
  readonly namespaced: boolean;
  /**
   * Whether writers mark kept attributes, raw content and types' names, for
   * `settle`: there are any, and namespaces whose prefixes they can clash with.
   */
  readonly marks: boolean;
  /** The types that can be left out for an unknown member: see `open-groups.ts`. */
  readonly openTypes: ReadonlySet<string>;
  /** The names of the root elements, by the name of their type. */
  readonly roots: ReadonlyMap<string, string>;
}

/** A piece of code that a generated module contains when it is referenced. */
export interface Helper {
  readonly name: string;
  readonly code: string;
}

/** What the emitters need to know about the other types. */

import type { TypeModel } from "../model.js";

export interface EmitContext {
  readonly types: ReadonlyMap<string, TypeModel>;
  readonly typeRef: (typeName: string) => string;
  /**
   * Whether writers mark kept attributes and raw content, for `settle`: a type
   * keeps attributes, and there are namespaces whose prefixes they can clash with.
   */
  readonly marks: boolean;
}

/** A piece of code that a generated module contains when it is referenced. */
export interface Helper {
  readonly name: string;
  readonly code: string;
}

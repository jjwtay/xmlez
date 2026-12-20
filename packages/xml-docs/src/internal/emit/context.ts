/** What the emitters need to know about the other types. */

import type { TypeModel } from "../model.js";

export interface EmitContext {
  readonly types: ReadonlyMap<string, TypeModel>;
  readonly typeRef: (typeName: string) => string;
}

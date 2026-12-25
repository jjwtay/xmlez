/** What is known while a DTD is read. */

import type { AttributeDeclaration, ElementDeclaration } from "../dtd.js";

/** A parameter entity: its text, or the file that has it. */
export type ParameterEntity =
  | { readonly text: string; readonly location: string }
  | { readonly file: string };

export interface ReadState {
  readonly load: (location: string) => string | Promise<string>;
  readonly parameterEntities: Map<string, ParameterEntity>;
  /** The texts of general entities, or `undefined` for a file. */
  readonly generalEntities: Map<string, string | undefined>;
  readonly elements: Map<string, ElementDeclaration>;
  readonly attributes: Map<string, Map<string, AttributeDeclaration>>;
  /** How much text the references to parameter entities have given. */
  expanded: number;
}

export function createReadState(load: ReadState["load"]): ReadState {
  return {
    load,
    parameterEntities: new Map(),
    generalEntities: new Map(),
    elements: new Map(),
    attributes: new Map(),
    expanded: 0,
  };
}

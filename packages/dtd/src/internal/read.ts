/** Reads a DTD and the files it refers to. */

import type { Dtd } from "./dtd.js";
import { readDeclarations } from "./read/declarations.js";
import { loadFailure, loadText } from "./read/load.js";
import { createReadState, type ReadState } from "./read/state.js";

/** Reads what the DTD at a location declares. Rejects with a `DtdError` when it cannot. */
export async function readDtd(location: string, load: ReadState["load"]): Promise<Dtd> {
  const state = createReadState(load);
  let text: string;
  try {
    text = await loadText(state, location);
  } catch (error) {
    throw new Error(loadFailure(location, error), { cause: error });
  }
  await readDeclarations(state, { text, location }, []);
  return state;
}

/** Reads `<!ENTITY …>`. The first declaration of an entity counts. */

import { resolveLocation } from "./load.js";
import { isName } from "./names.js";
import { entityValue, type OpenEntities } from "./references.js";
import type { ReadState } from "./state.js";
import { fail, type TextPosition } from "./text.js";

const LITERAL = `("[^"]*"|'[^']*')`;
const DECLARATION = new RegExp(
  `^(%\\s+)?([^\\s"']+)\\s+(?:${LITERAL}|SYSTEM\\s+${LITERAL}|PUBLIC\\s+(?:"[^"]*"|'[^']*')\\s+${LITERAL})\\s*(?:NDATA\\s+\\S+\\s*)?$`,
);

export async function readEntity(
  state: ReadState,
  body: string,
  position: TextPosition,
  open: OpenEntities,
): Promise<void> {
  const match = DECLARATION.exec(body);
  const [, percent, name = "", value, system, afterPublic] = match ?? [];
  if (match === null || !isName(name)) {
    return fail("The declaration of an entity cannot be read", position);
  }
  const file = (system ?? afterPublic)?.slice(1, -1);
  if (percent === undefined) {
    if (!state.generalEntities.has(name)) {
      state.generalEntities.set(
        name,
        value && (await entityValue(state, value.slice(1, -1), position, open)),
      );
    }
    return;
  }
  if (state.parameterEntities.has(name)) {
    return;
  }
  const { location } = position.source;
  state.parameterEntities.set(
    name,
    file === undefined
      ? { text: await entityValue(state, (value ?? "").slice(1, -1), position, open), location }
      : { file: resolveLocation(file, location) },
  );
}

/** Reads the attributes of `<!ATTLIST …>`. The first declaration of an attribute counts. */

import type { AttributeDeclaration, AttributeType } from "../dtd.js";
import { defaultValue } from "./default-value.js";
import { isName, isNameToken } from "./names.js";
import type { ReadState } from "./state.js";
import { excerpt, fail, type TextPosition } from "./text.js";

const ATTRIBUTE =
  /\s*([^\s"'<>()|]+)\s+(?:(CDATA|ID|IDREFS?|ENTITY|ENTITIES|NMTOKENS?)\b|(?:NOTATION\s*)?\(([^()]*)\))\s*(?:(#REQUIRED|#IMPLIED)|(#FIXED\s*)?("[^"]*"|'[^']*'))/y;

function attributeType(name: string | undefined, list: string): AttributeType | undefined {
  if (name !== undefined) {
    return { name };
  }
  const values = list.split("|").map((value) => value.trim());
  return values.every(isNameToken) ? { values: [...new Set(values)] } : undefined;
}

/** Adds the attributes in `text`, without parameter entities, to those of the element. */
export function readAttributes(
  state: ReadState,
  element: string,
  text: string,
  position: TextPosition,
): void {
  const attributes = state.attributes.get(element) ?? new Map<string, AttributeDeclaration>();
  state.attributes.set(element, attributes);
  let at = 0;
  while (at < text.length) {
    ATTRIBUTE.lastIndex = at;
    const match = ATTRIBUTE.exec(text);
    const [found = "", name = "", typeName, list = "", keyword, fixed, literal] = match ?? [];
    const type = attributeType(typeName, list);
    if (match === null || type === undefined || (!isName(name) && name !== "xmlns")) {
      return fail(
        `An attribute of ${element} cannot be read: "${excerpt(text.slice(at))}"`,
        position,
      );
    }
    at += found.length;
    if (!attributes.has(name)) {
      attributes.set(name, {
        name,
        type,
        required: keyword === "#REQUIRED",
        fixed: fixed !== undefined,
        value: literal && defaultValue(state, literal.slice(1, -1), type, position),
        position,
      });
    }
  }
}

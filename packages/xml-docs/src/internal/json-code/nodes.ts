/** JSON values as code for what `@xmlAny` and `@xmlAnyAttribute` keep. */

import { Misfit, wrongType } from "./misfit.js";
import { arrayCode, isJsonObject, objectCode, requireObject } from "./values.js";

const ATTRIBUTES = ":@";

function stringCode(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw wrongType(path, "a string", value);
  }
  return JSON.stringify(value);
}

/** The code of an object with only strings. */
export function stringsCode(value: unknown, path: string): string {
  return objectCode(
    Object.entries(requireObject(value, path)).map(([name, text]) => [
      name,
      stringCode(text, `${path}/${name}`),
    ]),
  );
}

/** The code of the attributes of a node. */
function attributesCode(value: unknown, path: string): string {
  const wrong = Object.keys(requireObject(value, path)).find((name) => !name.startsWith("@_"));
  if (wrong !== undefined) {
    throw new Misfit(path, `has the attribute ${JSON.stringify(wrong)}, which must start with @_`);
  }
  return stringsCode(value, path);
}

/** The code of an `XmlNode`: a text, or an element with its children and attributes. */
export function nodeCode(value: unknown, path: string): string {
  const entries = isJsonObject(value) ? Object.entries(value) : [];
  const [content, ...others] = entries.filter(([name]) => name !== ATTRIBUTES);
  const isText = content?.[0] === "#text";
  if (content === undefined || others.length > 0 || (isText && entries.length > 1)) {
    throw wrongType(path, "an XmlNode", value);
  }
  return objectCode(
    entries.map(([name, part]) => {
      const at = `${path}/${name}`;
      if (name === ATTRIBUTES) {
        return [name, attributesCode(part, at)];
      }
      return [name, isText ? stringCode(part, at) : arrayCode(part, at, nodeCode)];
    }),
  );
}

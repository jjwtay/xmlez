/** Names, as XML 1.0 (fifth edition) and Namespaces in XML have them. */

const START =
  "A-Z_a-z\\u{C0}-\\u{D6}\\u{D8}-\\u{F6}\\u{F8}-\\u{2FF}\\u{370}-\\u{37D}\\u{37F}-\\u{1FFF}" +
  "\\u{200C}\\u{200D}\\u{2070}-\\u{218F}\\u{2C00}-\\u{2FEF}\\u{3001}-\\u{D7FF}" +
  "\\u{F900}-\\u{FDCF}\\u{FDF0}-\\u{FFFD}\\u{10000}-\\u{EFFFF}";
const PART = `${START}\\-.0-9\\u{B7}\\u{300}-\\u{36F}\\u{203F}\\u{2040}`;

const NAME = new RegExp(`^[${START}][${PART}]*(?::[${START}][${PART}]*)?$`, "u");
const NAME_TOKEN = new RegExp(`^[:${PART}]+$`, "u");

/** Whether a text is a name, with one prefix at most. */
export function isName(text: string): boolean {
  return NAME.test(text);
}

/** Whether a text can be one of the values that an attribute lists. */
export function isNameToken(text: string): boolean {
  return NAME_TOKEN.test(text);
}

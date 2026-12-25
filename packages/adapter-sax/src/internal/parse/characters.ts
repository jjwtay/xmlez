/** The characters that XML does not allow. */

/** Halves of surrogate pairs are let through, as the other adapters do. */
const FORBIDDEN = /[^\t\n\r\u0020-\uFFFD]/;

/** The first character of `text` that XML does not allow, also in comments and CDATA. */
export function forbiddenCharacter(text: string): RegExpExecArray | null {
  return FORBIDDEN.exec(text);
}

/** The character of a reference such as `&#65;`, or `undefined` when XML does not allow it. */
export function characterOf(
  decimal: string | undefined,
  hex: string | undefined,
): string | undefined {
  const code = decimal === undefined ? Number.parseInt(hex ?? "", 16) : Number(decimal);
  if (!(code <= 0x10_ffff) || (code >= 0xd800 && code <= 0xdfff)) return undefined;
  const character = String.fromCodePoint(code);
  return forbiddenCharacter(character) === null ? character : undefined;
}

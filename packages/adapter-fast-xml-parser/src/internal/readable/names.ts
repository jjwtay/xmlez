/** Names as XML 1.0 has them, for regular expressions with the flag `u`. */

const START = String.raw`:A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}`;

const CHARACTER = String.raw`[${START}\-.0-9\u00B7\u0300-\u036F\u203F\u2040]`;

/** The pattern of a name. */
export const NAME: string = `[${START}]${CHARACTER}*`;

/** The pattern of a value in a list, which can start with any character of a name. */
export const NAME_TOKEN: string = `${CHARACTER}+`;

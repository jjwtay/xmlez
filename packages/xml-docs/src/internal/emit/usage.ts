/** Finds which helpers and adapter imports generated code refers to. */

import { HELPERS } from "./helpers.js";

export const ADAPTER_VALUES: readonly string[] = [
  "XmlDataError",
  "createElement",
  "createText",
  "getAttributes",
  "getChildren",
  "getTagName",
  "isXmlText",
];

export const ADAPTER_TYPES: readonly string[] = [
  "XmlAdapter",
  "XmlDocument",
  "XmlElement",
  "XmlNode",
  "XmlReadOptions",
  "XmlReadReport",
  "XmlReadReportReason",
  "XmlWriteOptions",
];

export function uses(code: string, name: string): boolean {
  // Not preceded by an identifier character or a property-access dot (but a
  // spread's "..." is fine).
  return new RegExp(`(?<![\\w$])(?<![^.]\\.)${name.replace("$", "\\$")}\\b`).test(code);
}

/**
 * Whether `code` needs a helper. Functions count only when called (`name(` or
 * `name<`), so words in error messages, such as "one" in "at most one of", do not.
 */
export function references(code: string, helper: (typeof HELPERS)[number]): boolean {
  return helper.code.startsWith("function ")
    ? new RegExp(`(?<![\\w$])(?<![^.]\\.)${helper.name}[(<]`).test(code)
    : uses(code, helper.name);
}

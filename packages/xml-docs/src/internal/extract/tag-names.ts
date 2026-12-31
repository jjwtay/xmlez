/** The `@xml*` tags, and reading a tag's text. */

import type { JSDocTagInfo } from "typescript/sync";

export const TYPE_TAGS: ReadonlySet<string> = new Set(["xmlRoot", "xmlNamespace"]);

export const PROPERTY_TAGS: ReadonlySet<string> = new Set([
  "xmlAttribute",
  "xmlElement",
  "xmlText",
  "xmlList",
  "xmlItem",
  "xmlIgnore",
  "xmlKind",
  "xmlType",
  "xmlNil",
  "xmlAny",
  "xmlAnyAttribute",
  "xmlNamespace",
  "xmlTokens",
  "xmlInteger",
  "xmlDecimal",
  "xmlOpenGroup",
  "xmlDefault",
]);

/** Tags that decide how a property maps to XML; at most one per property. */
export const KIND_TAGS: readonly string[] = [
  "xmlAttribute",
  "xmlElement",
  "xmlText",
  "xmlList",
  "xmlKind",
  "xmlType",
  "xmlNil",
  "xmlAny",
  "xmlAnyAttribute",
];

export function tagText(tag: JSDocTagInfo | undefined): string {
  return tag?.text?.trim() ?? "";
}

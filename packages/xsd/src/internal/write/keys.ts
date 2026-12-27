/** The attribute names each kind of `@xsd*` tag accepts. */

export const TYPE_KEYS = new Set(["abstract", "final", "block", "mixed", "simpleType"]);

export const PROHIBITED_KEYS = new Set(["name", "ref", "form"]);

export const ELEMENT_KEYS = new Set([
  "name",
  "type",
  "simpleType",
  "substitutionGroup",
  "default",
  "fixed",
  "nillable",
  "abstract",
  "final",
  "block",
  "form",
  "doc",
]);

export const ATTRIBUTE_KEYS = new Set([
  "type",
  "simpleType",
  "use",
  "default",
  "fixed",
  "form",
  "ref",
]);

export const GLOBAL_ATTRIBUTE_KEYS = new Set([
  "name",
  "type",
  "simpleType",
  "default",
  "fixed",
  "doc",
]);

export const SCHEMA_KEYS = new Set([
  "elementFormDefault",
  "attributeFormDefault",
  "version",
  "finalDefault",
  "blockDefault",
]);

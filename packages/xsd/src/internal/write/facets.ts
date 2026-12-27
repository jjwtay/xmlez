/** Facets from `@xsd*` tags and from JSON Schema tags. */

import type { Annotation as TagAnnotation, ScalarType } from "@xmlez/xml-docs";
import type { Facet, SimpleTypeRestriction } from "../../model.js";
import { parseAttributes } from "../annotations.js";
import { type JsonRestriction, jsonRestriction } from "../json-schema/restriction.js";
import { type JsonTags, readJsonTags } from "../json-schema/tags.js";
import { tags } from "./tags.js";
import type { WriterState } from "./state.js";

const FACETS = new Set([
  "minExclusive",
  "minInclusive",
  "maxExclusive",
  "maxInclusive",
  "totalDigits",
  "fractionDigits",
  "length",
  "minLength",
  "maxLength",
  "whiteSpace",
  "pattern",
  "enumeration",
]);

function facetOf(kind: string, value: string): Facet | undefined {
  if (!FACETS.has(kind)) {
    return undefined;
  }
  switch (kind) {
    case "minExclusive":
    case "minInclusive":
    case "maxExclusive":
    case "maxInclusive":
    case "pattern":
    case "enumeration":
      return { kind, value };
    case "totalDigits":
    case "fractionDigits":
    case "length":
    case "minLength":
    case "maxLength":
      return { kind, value: Number(value) };
    case "whiteSpace":
      return value === "preserve" || value === "replace" || value === "collapse"
        ? { kind, value }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * A restriction of `base` by `facets`; patterns that must also match each
 * restrict it first, innermost first, since patterns of one restriction are
 * alternatives.
 */
export function restrictionOf(
  base: string,
  facets: readonly Facet[],
  innerPatterns: readonly string[],
): SimpleTypeRestriction {
  let inner: SimpleTypeRestriction | undefined;
  for (const pattern of innerPatterns) {
    const facet: Facet = { kind: "pattern", value: pattern };
    inner =
      inner === undefined
        ? { kind: "restriction", base, facets: [facet] }
        : {
            kind: "restriction",
            simpleType: { kind: "simpleType", derivation: inner },
            facets: [facet],
          };
  }
  return inner === undefined
    ? { kind: "restriction", base, facets }
    : { kind: "restriction", simpleType: { kind: "simpleType", derivation: inner }, facets };
}

export function facetsOf(
  state: WriterState,
  annotations: readonly TagAnnotation[],
  context: string,
): Facet[] {
  const result: Facet[] = [];
  for (const text of tags(annotations, "xsdFacets")) {
    const parsed = parseAttributes(text);
    if (typeof parsed === "string") {
      state.warn(`${context}: ${parsed}`);
      continue;
    }
    for (const [kind, value] of parsed) {
      const facet = facetOf(kind, value);
      if (facet === undefined) {
        state.warn(`${context}: unknown facet "${kind}"`);
      } else {
        result.push(facet);
      }
    }
  }
  return result;
}

/** A scalar that a built-in type can stand for: neither a list nor an enumeration. */
export type PlainScalar = Exclude<ScalarType, { readonly kind: "enum" | "tokens" }>;

export function isPlain(scalar: ScalarType): scalar is PlainScalar {
  return scalar.kind !== "enum" && scalar.kind !== "tokens";
}

/** Whether the numbers of a scalar are integers by its type or its `@xmlInteger`. */
export function hasIntegers(scalar: ScalarType): boolean {
  switch (scalar.kind) {
    case "bigint":
      return true;
    case "number":
      return scalar.integer === true;
    case "enum":
      return scalar.integer === true || scalar.allowBigint === true;
    default:
      return false;
  }
}

/** What the JSON Schema tags of a scalar are read for. */
function jsonKind(scalar: PlainScalar): "number" | "string" | "boolean" | "decimal" {
  switch (scalar.kind) {
    case "bigint":
      return "number";
    case "string":
      return scalar.decimal === true ? "decimal" : "string";
    default:
      return scalar.kind;
  }
}

/** The built-in type and facets JSON Schema tags give a scalar; reports what cannot be written. */
export function jsonFacets(
  state: WriterState,
  scalar: PlainScalar,
  jsonTags: JsonTags,
  context: string,
): JsonRestriction {
  const restriction = jsonRestriction(jsonKind(scalar), {
    ...jsonTags,
    integer: jsonTags.integer || hasIntegers(scalar),
  });
  for (const problem of restriction.problems) {
    state.warn(`${context}: ${problem}`);
  }
  return restriction;
}

/** The `@minItems` and `@maxItems` of a list, from its JSON Schema tags. */
export function itemCounts(
  annotations: readonly TagAnnotation[],
): [min: number | undefined, max: number | undefined] {
  const jsonTags = readJsonTags(annotations);
  return [jsonTags.minItems, jsonTags.maxItems];
}

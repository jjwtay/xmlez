/** Turns JSON Schema tags into an XSD base type and facets. */

import type { Facet } from "../../model.js";
import type { JsonTags } from "./tags.js";
import { toXsdPatternSteps } from "./pattern.js";

/** Built-in integer types, and the bounds `@minimum` and `@maximum` give them. */
const INTEGER_TYPES: readonly (readonly [string, string | undefined, string | undefined])[] = [
  ["positiveInteger", "1", undefined],
  ["nonNegativeInteger", "0", undefined],
  ["negativeInteger", undefined, "-1"],
  ["nonPositiveInteger", undefined, "0"],
  ["byte", "-128", "127"],
  ["short", "-32768", "32767"],
  ["int", "-2147483648", "2147483647"],
  ["unsignedByte", "0", "255"],
  ["unsignedShort", "0", "65535"],
  ["unsignedInt", "0", "4294967295"],
];

const FORMATS: ReadonlyMap<string, string> = new Map([
  ["date-time", "dateTime"],
  ["date", "date"],
  ["time", "time"],
  ["duration", "duration"],
  ["uri", "anyURI"],
  ["uri-reference", "anyURI"],
  ["iri", "anyURI"],
  ["iri-reference", "anyURI"],
]);

/** Built-in types whose values the length facets apply to. */
const LENGTH_TYPES: ReadonlySet<string> = new Set(["string", "anyURI", "base64Binary"]);

/** A built-in type for a scalar, and the facets restricting it, from its JSON Schema tags. */
export interface JsonRestriction {
  /** The built-in type's local name. */
  readonly base: string;
  readonly facets: readonly Facet[];
  /**
   * Patterns that must match besides the one in `facets`, innermost first:
   * XSD writes each in a restriction of its own.
   */
  readonly innerPatterns: readonly string[];
  /** Tags that cannot be written, as messages. */
  readonly problems: readonly string[];
}

function same(a: string | undefined, b: string | undefined): boolean {
  return a === b || (a !== undefined && b !== undefined && Number(a) === Number(b));
}

function numberRestriction(tags: JsonTags): JsonRestriction {
  const problems: string[] = [];
  let minimum = tags.minimum;
  let maximum = tags.maximum;
  let base = "double";
  const facets: Facet[] = [];
  const fractionDigits =
    tags.multipleOf === undefined || tags.integer
      ? undefined
      : Math.round(-Math.log10(tags.multipleOf));
  if (tags.integer) {
    // The narrowest built-in type whose own bounds are the tags', else one bound.
    const exact = INTEGER_TYPES.find(([, min, max]) => same(min, minimum) && same(max, maximum));
    const oneSided = INTEGER_TYPES.find(
      ([, min, max]) =>
        (max === undefined && min !== undefined && same(min, minimum)) ||
        (min === undefined && max !== undefined && same(max, maximum)),
    );
    const chosen = exact ?? oneSided;
    base = chosen?.[0] ?? "integer";
    if (chosen !== undefined) {
      minimum = chosen[1] === undefined ? minimum : undefined;
      maximum = chosen[2] === undefined ? maximum : undefined;
    }
  } else if (
    fractionDigits !== undefined &&
    fractionDigits >= 0 &&
    tags.multipleOf === 10 ** -fractionDigits
  ) {
    base = "decimal";
    facets.push({ kind: "fractionDigits", value: fractionDigits });
  } else if (tags.multipleOf !== undefined && tags.multipleOf !== 1) {
    problems.push(`@multipleOf ${String(tags.multipleOf)} cannot be written as a facet`);
  }
  const bounds: Facet[] = [
    ...(minimum === undefined ? [] : [{ kind: "minInclusive" as const, value: minimum }]),
    ...(tags.exclusiveMinimum === undefined
      ? []
      : [{ kind: "minExclusive" as const, value: tags.exclusiveMinimum }]),
    ...(maximum === undefined ? [] : [{ kind: "maxInclusive" as const, value: maximum }]),
    ...(tags.exclusiveMaximum === undefined
      ? []
      : [{ kind: "maxExclusive" as const, value: tags.exclusiveMaximum }]),
  ];
  // Bounds come before digits, as XSD writes them.
  return { base, facets: [...bounds, ...facets], innerPatterns: [], problems };
}

/** `length` when the bounds are equal, else `minLength` and `maxLength`. */
export function lengthFacets(min: number | undefined, max: number | undefined): Facet[] {
  if (min !== undefined && min === max) {
    return [{ kind: "length", value: min }];
  }
  return [
    ...(min === undefined ? [] : [{ kind: "minLength" as const, value: min }]),
    ...(max === undefined ? [] : [{ kind: "maxLength" as const, value: max }]),
  ];
}

/** The restriction with a `@pattern` too. */
function withPattern(restriction: JsonRestriction, pattern: string | undefined): JsonRestriction {
  if (pattern === undefined) {
    return restriction;
  }
  const steps = toXsdPatternSteps(pattern);
  const last = steps?.at(-1);
  if (steps === undefined || last === undefined) {
    const problem = `@pattern "${pattern}" cannot be written as an XSD pattern`;
    return { ...restriction, problems: [...restriction.problems, problem] };
  }
  return {
    ...restriction,
    facets: [...restriction.facets, { kind: "pattern", value: last }],
    innerPatterns: steps.slice(0, -1),
  };
}

function stringRestriction(tags: JsonTags): JsonRestriction {
  const base =
    (tags.format === undefined ? undefined : FORMATS.get(tags.format)) ??
    (tags.contentEncoding === "base64" ? "base64Binary" : "string");
  const facets: Facet[] = LENGTH_TYPES.has(base)
    ? lengthFacets(tags.minLength, tags.maxLength)
    : [];
  return withPattern({ base, facets, innerPatterns: [], problems: [] }, tags.pattern);
}

/** A decimal in a string: the bounds and digits of a number, and the pattern of a string. */
function decimalRestriction(tags: JsonTags): JsonRestriction {
  const number = numberRestriction({ ...tags, integer: false });
  const problems =
    tags.minLength === undefined && tags.maxLength === undefined
      ? number.problems
      : [...number.problems, "@minLength and @maxLength cannot be written for a decimal"];
  return withPattern({ ...number, base: "decimal", problems }, tags.pattern);
}

/** The built-in type and facets a number, string or decimal has by its JSON Schema tags. */
export function jsonRestriction(
  kind: "number" | "string" | "boolean" | "decimal",
  tags: JsonTags,
): JsonRestriction {
  switch (kind) {
    case "number":
      return numberRestriction(tags);
    case "string":
      return stringRestriction(tags);
    case "decimal":
      return decimalRestriction(tags);
    case "boolean":
      return { base: "boolean", facets: [], innerPatterns: [], problems: [] };
  }
}

/** What a restriction by facets makes of a simple type. */

import { type Constraints, type SimpleInfo, hasIntegers } from "./simple.js";
import { isNumber, readsAs } from "./values.js";

interface FacetLike {
  readonly kind: string;
  readonly value?: unknown;
}

/** A facet's value as a number JSON can hold exactly enough, if it is one. */
function numberOf(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : Number(String(value).trim());
  if (String(value).trim() === "" || !Number.isFinite(number)) {
    return undefined;
  }
  return Number.isInteger(number) && !Number.isSafeInteger(number) ? undefined : number;
}

/** The length facets of one restriction step, counted in characters (or items) with `scale`. */
function lengthConstraints(facets: readonly FacetLike[], scale: number): Constraints {
  if (scale === 0) {
    return {};
  }
  const result: { minLength?: number; maxLength?: number } = {};
  for (const facet of facets) {
    const value = numberOf(facet.value);
    if (value === undefined) {
      continue;
    }
    if (facet.kind === "length" || facet.kind === "minLength") {
      result.minLength = value * scale;
    }
    if (facet.kind === "length" || facet.kind === "maxLength") {
      result.maxLength = value * scale;
    }
  }
  return result;
}

const BOUND_FACETS: ReadonlyMap<
  string,
  "minimum" | "exclusiveMinimum" | "maximum" | "exclusiveMaximum"
> = new Map([
  ["minInclusive", "minimum"],
  ["minExclusive", "exclusiveMinimum"],
  ["maxInclusive", "maximum"],
  ["maxExclusive", "exclusiveMaximum"],
] as const);

function boundConstraints(facets: readonly FacetLike[]): Constraints {
  const result: {
    -readonly [K in keyof Constraints]: Constraints[K];
  } = {};
  for (const facet of facets) {
    const key = BOUND_FACETS.get(facet.kind);
    const value = numberOf(facet.value);
    if (key !== undefined && value !== undefined) {
      result[key] = value;
    }
    if (facet.kind === "fractionDigits" && value === 0) {
      result.integer = true;
    }
    if (facet.kind === "totalDigits" && value !== undefined) {
      result.totalDigits = value;
    }
  }
  return result;
}

function patternStep(facets: readonly FacetLike[]): readonly (readonly string[])[] {
  const patterns = facets.flatMap((facet) =>
    facet.kind === "pattern" && typeof facet.value === "string" ? [facet.value] : [],
  );
  return patterns.length === 0 ? [] : [patterns];
}

/** Facets that do not reject a text here: an enumeration is in `listed`. */
const KEEPS_TEXTS: ReadonlySet<string> = new Set(["enumeration", "whiteSpace"]);

/** The values that enumeration facets list. */
function listedValues(facets: readonly FacetLike[] | undefined): readonly string[] {
  return (facets ?? []).flatMap((facet) =>
    facet.kind === "enumeration" && typeof facet.value === "string" ? [facet.value] : [],
  );
}

/** The first listed value of a union that can be written in other ways, such as 1 and 01. */
export function uncheckedValue(
  base: SimpleInfo,
  facets: readonly FacetLike[] | undefined,
): string | undefined {
  const isUnionOfTexts =
    base.category === "string" && base.list !== true && base.members !== undefined;
  return isUnionOfTexts
    ? listedValues(facets).find((value) => readsAs(base, value) === "value")
    : undefined;
}

/** What `numbers: "exact"` keeps of a base whose listed values have numbers among them. */
function exactListed(base: SimpleInfo, values: readonly string[]): Partial<SimpleInfo> {
  if (base.exact !== true) {
    return {};
  }
  const numbers = values.filter((value) => isNumber(base, value));
  const isSafe =
    base.safe === true ||
    (hasIntegers(base) && numbers.every((value) => Number.isSafeInteger(Number(value))));
  return {
    exact: true,
    ...(base.decimal === true ? { decimal: true } : {}),
    ...(isSafe ? { safe: true } : {}),
  };
}

/** A restriction of `base` by `facets`: enumerations become literals, other facets constraints. */
export function restrict(base: SimpleInfo, facets: readonly FacetLike[] | undefined): SimpleInfo {
  const all = facets ?? [];
  if (base.list === true) {
    const constraints = { ...base.constraints, ...lengthConstraints(all, 1) };
    return { ...base, constraints };
  }
  const values = listedValues(all);
  if (values.length > 0 && base.category === "string" && uncheckedValue(base, all) === undefined) {
    return { category: "string", literals: values };
  }
  const inherited = base.constraints ?? {};
  const narrowed = all.some(({ kind }) => !KEEPS_TEXTS.has(kind)) ? { narrowed: true } : {};
  switch (base.category) {
    case "number": {
      const constraints = { ...inherited, ...boundConstraints(all) };
      if (values.length === 0) {
        return { ...base, ...narrowed, constraints };
      }
      const literals = values.filter((value) => base.literals?.includes(value) === true);
      // A string of the base can be a number too: with "1", the value 01 is still one.
      if (!values.some((value) => isNumber(base, value))) {
        return { category: "string", literals };
      }
      return {
        category: "number",
        ...(literals.length === 0 ? {} : { literals }),
        ...(base.integers === true ? { integers: true } : {}),
        ...exactListed(base, values),
        constraints,
      };
    }
    case "string": {
      const patterns = [...(inherited.patterns ?? []), ...patternStep(all)];
      return {
        ...base,
        ...(values.length === 0 ? {} : { listed: values }),
        ...narrowed,
        constraints: {
          ...inherited,
          ...lengthConstraints(all, base.lengthScale ?? 1),
          ...(patterns.length === 0 ? {} : { patterns }),
        },
      };
    }
    case "boolean":
      return base;
  }
}

/**
 * What a simple type's values are, for its TypeScript type and the JSON
 * Schema tags that describe it.
 */
export interface SimpleInfo {
  readonly category: "string" | "number" | "boolean";
  /** String values allowed besides the category (with `number`) or instead of it (with `string`). */
  readonly literals?: readonly string[];
  /** A space-separated list of such values (`xs:list`). */
  readonly list?: boolean;
  /**
   * Characters per unit of the length facets: 2 for `hexBinary` (octets),
   * 0 where they cannot be checked on the text (`base64Binary`, `QName`,
   * `NOTATION`); 1 when absent.
   */
  readonly lengthScale?: number;
  /** Every number is an integer, where `constraints` do not say so: a union of integer types. */
  readonly integers?: boolean;
  readonly constraints?: Constraints;
}

/** Facets that JSON Schema can check. Lengths count characters, or items of a list. */
export interface Constraints {
  readonly integer?: boolean;
  readonly minimum?: number;
  readonly exclusiveMinimum?: number;
  readonly maximum?: number;
  readonly exclusiveMaximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  /** XSD patterns, by derivation step: every step must match, any pattern of a step. */
  readonly patterns?: readonly (readonly string[])[];
}

interface FacetLike {
  readonly kind: string;
  readonly value?: unknown;
}

/** Built-in types that are lists of names. */
const LIST_TYPES: ReadonlySet<string> = new Set(["NMTOKENS", "IDREFS", "ENTITIES"]);

const DECIMAL_TYPES: ReadonlySet<string> = new Set(["float", "double", "decimal"]);

/** Built-in integer types and their value space (bounds beyond safe integers are left out). */
const INTEGER_TYPES: ReadonlyMap<string, Constraints> = new Map<string, Constraints>([
  ["integer", {}],
  ["long", {}],
  ["nonPositiveInteger", { maximum: 0 }],
  ["negativeInteger", { maximum: -1 }],
  ["int", { minimum: -2_147_483_648, maximum: 2_147_483_647 }],
  ["short", { minimum: -32_768, maximum: 32_767 }],
  ["byte", { minimum: -128, maximum: 127 }],
  ["nonNegativeInteger", { minimum: 0 }],
  ["unsignedLong", { minimum: 0 }],
  ["unsignedInt", { minimum: 0, maximum: 4_294_967_295 }],
  ["unsignedShort", { minimum: 0, maximum: 65_535 }],
  ["unsignedByte", { minimum: 0, maximum: 255 }],
  ["positiveInteger", { minimum: 1 }],
]);

/** Built-in types whose length facets do not count characters of the text. */
const UNCOUNTED_TYPES: ReadonlySet<string> = new Set(["base64Binary", "QName", "NOTATION"]);

export function builtInInfo(local: string): SimpleInfo {
  const bounds = INTEGER_TYPES.get(local);
  if (bounds !== undefined) {
    return { category: "number", constraints: { integer: true, ...bounds } };
  }
  if (DECIMAL_TYPES.has(local)) {
    return { category: "number" };
  }
  if (LIST_TYPES.has(local)) {
    return { category: "string", list: true };
  }
  if (local === "boolean") {
    return { category: "boolean" };
  }
  if (local === "hexBinary") {
    return { category: "string", lengthScale: 2 };
  }
  return UNCOUNTED_TYPES.has(local)
    ? { category: "string", lengthScale: 0 }
    : { category: "string" };
}

export function expressionOf(info: SimpleInfo): string {
  const literals = (info.literals ?? []).map((literal) => JSON.stringify(literal));
  const item =
    literals.length === 0
      ? info.category
      : info.category === "number"
        ? ["number", ...literals].join(" | ")
        : literals.join(" | ");
  if (info.list !== true) {
    return item;
  }
  return item.includes(" | ") ? `readonly (${item})[]` : `readonly ${item}[]`;
}

/** Whether every number among the values is an integer, which `@xmlInteger` says. */
export function hasIntegers(info: SimpleInfo): boolean {
  return (
    info.category === "number" && (info.integers === true || info.constraints?.integer === true)
  );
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
  }
  return result;
}

function patternStep(facets: readonly FacetLike[]): readonly (readonly string[])[] {
  const patterns = facets.flatMap((facet) =>
    facet.kind === "pattern" && typeof facet.value === "string" ? [facet.value] : [],
  );
  return patterns.length === 0 ? [] : [patterns];
}

/** An integer, as XML Schema writes it. */
const INTEGER = /^[+-]?\d+$/;

/** A number, as XML Schema writes it. */
const NUMBER = /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[+-]?INF|NaN)$/;

/** A restriction of `base` by `facets`: enumerations become literals, other facets constraints. */
export function restrict(base: SimpleInfo, facets: readonly FacetLike[] | undefined): SimpleInfo {
  const all = facets ?? [];
  if (base.list === true) {
    const constraints = { ...base.constraints, ...lengthConstraints(all, 1) };
    return { ...base, constraints };
  }
  const values = all.flatMap((facet) =>
    facet.kind === "enumeration" && typeof facet.value === "string" ? [facet.value] : [],
  );
  if (values.length > 0 && base.category === "string") {
    return { category: "string", literals: values };
  }
  const inherited = base.constraints ?? {};
  switch (base.category) {
    case "number": {
      const constraints = { ...inherited, ...boundConstraints(all) };
      if (values.length === 0) {
        return { ...base, constraints };
      }
      const literals = values.filter((value) => base.literals?.includes(value) === true);
      const lexical = hasIntegers(base) ? INTEGER : NUMBER;
      // A string of the base can be a number too: with "1", the value 01 is still one.
      if (!values.some((value) => lexical.test(value.trim()))) {
        return { category: "string", literals };
      }
      return {
        category: "number",
        ...(literals.length === 0 ? {} : { literals }),
        ...(base.integers === true ? { integers: true } : {}),
        constraints,
      };
    }
    case "string": {
      const patterns = [...(inherited.patterns ?? []), ...patternStep(all)];
      return {
        ...base,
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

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
  /** Its numbers have no exponent, and are not infinite: `xs:decimal`. */
  readonly decimal?: boolean;
  /** Its numbers keep every digit, with `numbers: "exact"`. */
  readonly exact?: boolean;
  /** A `number` has all of its integers, where `constraints` do not say so. */
  readonly safe?: boolean;
  /** What its numbers are read as where the facets do not decide it: the type of an attribute declared again. */
  readonly readAs?: "number" | "bigint" | "decimal";
  readonly constraints?: Constraints;
  /** It takes every text, such as `xs:string`, unless it is `narrowed`. */
  readonly anyText?: boolean;
  /** A facet can reject some of its texts. */
  readonly narrowed?: boolean;
  /** The members of a union, in order. */
  readonly members?: readonly SimpleInfo[];
  /** The values that an enumeration of a union lists, when the type does not have them. */
  readonly listed?: readonly string[];
}

/** Facets that JSON Schema can check. Lengths count characters, or items of a list. */
export interface Constraints {
  readonly integer?: boolean;
  readonly minimum?: number;
  readonly exclusiveMinimum?: number;
  readonly maximum?: number;
  readonly exclusiveMaximum?: number;
  readonly totalDigits?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  /** XSD patterns, by derivation step: every step must match, any pattern of a step. */
  readonly patterns?: readonly (readonly string[])[];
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

/** Built-in types that take every text. */
const ANY_TEXT_TYPES: ReadonlySet<string> = new Set([
  "string",
  "normalizedString",
  "token",
  "anySimpleType",
]);

/** Built-in types whose length facets do not count characters of the text. */
const UNCOUNTED_TYPES: ReadonlySet<string> = new Set(["base64Binary", "QName", "NOTATION"]);

export function builtInInfo(local: string, numbers: "native" | "exact"): SimpleInfo {
  const exact = numbers === "exact" ? { exact: true } : {};
  const bounds = INTEGER_TYPES.get(local);
  if (bounds !== undefined) {
    return { category: "number", ...exact, constraints: { integer: true, ...bounds } };
  }
  if (DECIMAL_TYPES.has(local)) {
    return { category: "number", ...exact, ...(local === "decimal" ? { decimal: true } : {}) };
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
  if (ANY_TEXT_TYPES.has(local)) {
    return { category: "string", anyText: true };
  }
  return UNCOUNTED_TYPES.has(local)
    ? { category: "string", lengthScale: 0 }
    : { category: "string" };
}

/** Every integer with this many digits is a safe one. */
const SAFE_DIGITS = 15;

/** Whether the facets leave only integers that a `number` has. Bounds that it does not have are not among them. */
function isSafe({ safe, constraints = {} }: SimpleInfo): boolean {
  const { minimum, exclusiveMinimum, maximum, exclusiveMaximum, totalDigits } = constraints;
  return (
    safe === true ||
    (totalDigits !== undefined && totalDigits <= SAFE_DIGITS) ||
    ((minimum ?? exclusiveMinimum) !== undefined && (maximum ?? exclusiveMaximum) !== undefined)
  );
}

/** What the numbers of a type are read as: a `decimal` is a string with `@xmlDecimal`. */
export function numberType(info: SimpleInfo): "number" | "bigint" | "decimal" {
  if (info.exact !== true) {
    return "number";
  }
  if (info.readAs !== undefined) {
    return info.readAs;
  }
  if (hasIntegers(info)) {
    return isSafe(info) ? "number" : "bigint";
  }
  return info.decimal === true ? "decimal" : "number";
}

/** The tag that says which numbers a property has, where its TypeScript type does not. */
export function numberTags(info: SimpleInfo): string[] {
  if (info.category !== "number") {
    return [];
  }
  const type = numberType(info);
  if (type === "decimal") {
    return ["@xmlDecimal"];
  }
  return type === "number" && hasIntegers(info) ? ["@xmlInteger"] : [];
}

function categoryType(info: SimpleInfo): string {
  if (info.category !== "number") {
    return info.category;
  }
  const type = numberType(info);
  return type === "decimal" ? "string" : type;
}

export function expressionOf(info: SimpleInfo): string {
  const literals = (info.literals ?? []).map((literal) => JSON.stringify(literal));
  const item =
    literals.length === 0
      ? categoryType(info)
      : info.category === "number"
        ? [categoryType(info), ...literals].join(" | ")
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

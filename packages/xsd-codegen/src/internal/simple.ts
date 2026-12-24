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

export function builtInInfo(local: string): SimpleInfo {
  const bounds = INTEGER_TYPES.get(local);
  if (bounds !== undefined) {
    return { category: "number", constraints: { integer: true, ...bounds } };
  }
  if (DECIMAL_TYPES.has(local)) {
    return { category: "number", ...(local === "decimal" ? { decimal: true } : {}) };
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

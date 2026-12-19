/**
 * Reading the JSDoc tags of ts-json-schema-generator
 * (https://github.com/vega/ts-json-schema-generator) as XML Schema: built-in
 * types, facets, occurrences and values, for declarations without `@xsd*`
 * tags.
 */

import type { Facet } from "../model.js";

interface TagLike {
  readonly name: string;
  readonly text: string;
}

/** What the JSON Schema tags of a declaration say, read as numbers and strings. */
export interface JsonTags {
  readonly integer: boolean;
  readonly minimum?: string;
  readonly exclusiveMinimum?: string;
  readonly maximum?: string;
  readonly exclusiveMaximum?: string;
  readonly multipleOf?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly pattern?: string;
  readonly format?: string;
  readonly contentEncoding?: string;
  readonly default?: string;
  readonly const?: string;
}

const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

/** A number tag's value in the lexical form of `xs:decimal`, if it is a finite number. */
function decimalText(text: string): string | undefined {
  const trimmed = text.trim();
  if (DECIMAL.test(trimmed)) {
    return trimmed;
  }
  const number = Number(trimmed);
  if (trimmed === "" || !Number.isFinite(number)) {
    return undefined;
  }
  // Exponents have no place in xs:decimal: spell the number out.
  return number.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 });
}

function count(text: string): number | undefined {
  const number = Number(text.trim());
  return text.trim() !== "" && Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

/** A JSON value in a tag, or the text itself when it is not JSON (as ts-json-schema-generator reads it). */
function jsonValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text.trim();
  }
}

/** A JSON value as an XSD value: lists are space-separated. */
export function lexicalOf(value: unknown): string | undefined {
  switch (typeof value) {
    case "string":
      return value;
    case "number":
      return Number.isFinite(value) ? String(value) : undefined;
    case "boolean":
      return String(value);
    default: {
      if (!Array.isArray(value)) {
        return undefined;
      }
      const items: unknown[] = value;
      const lexical = items.map((item) => (typeof item === "object" ? undefined : lexicalOf(item)));
      return lexical.every((item) => item !== undefined) ? lexical.join(" ") : undefined;
    }
  }
}

/**
 * The JSON Schema tags among a declaration's annotations. Where `@xsd*` tags
 * say the same thing, they come first: callers decide.
 */
export function readJsonTags(annotations: readonly TagLike[]): JsonTags {
  const text = (name: string): string | undefined =>
    annotations.find((annotation) => annotation.name === name)?.text;
  const number = (name: string): string | undefined => {
    const value = text(name);
    return value === undefined ? undefined : decimalText(value);
  };
  const counted = (name: string): number | undefined => {
    const value = text(name);
    return value === undefined ? undefined : count(value);
  };
  const value = (name: string): string | undefined => {
    const raw = text(name);
    return raw === undefined ? undefined : lexicalOf(jsonValue(raw));
  };
  const multipleOf = Number(text("multipleOf") ?? Number.NaN);
  const result: { -readonly [K in keyof JsonTags]: JsonTags[K] } = {
    integer: text("asType")?.trim() === "integer" || multipleOf === 1,
  };
  const entries = {
    minimum: number("minimum"),
    exclusiveMinimum: number("exclusiveMinimum"),
    maximum: number("maximum"),
    exclusiveMaximum: number("exclusiveMaximum"),
    multipleOf: Number.isFinite(multipleOf) && multipleOf > 0 ? multipleOf : undefined,
    minLength: counted("minLength"),
    maxLength: counted("maxLength"),
    minItems: counted("minItems"),
    maxItems: counted("maxItems"),
    pattern: text("pattern")?.trim(),
    format: text("format")?.trim(),
    contentEncoding: text("contentEncoding")?.trim(),
    default: value("default"),
    const: value("const"),
  };
  for (const [key, entry] of Object.entries(entries)) {
    if (entry !== undefined) {
      Reflect.set(result, key, entry);
    }
  }
  return result;
}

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

function stringRestriction(tags: JsonTags): JsonRestriction {
  const problems: string[] = [];
  const base =
    (tags.format === undefined ? undefined : FORMATS.get(tags.format)) ??
    (tags.contentEncoding === "base64" ? "base64Binary" : "string");
  const facets: Facet[] = LENGTH_TYPES.has(base)
    ? lengthFacets(tags.minLength, tags.maxLength)
    : [];
  let innerPatterns: string[] = [];
  if (tags.pattern !== undefined) {
    const steps = toXsdPatternSteps(tags.pattern);
    const last = steps?.at(-1);
    if (steps === undefined || last === undefined) {
      problems.push(`@pattern "${tags.pattern}" cannot be written as an XSD pattern`);
    } else {
      facets.push({ kind: "pattern", value: last });
      innerPatterns = steps.slice(0, -1);
    }
  }
  return { base, facets, innerPatterns, problems };
}

/** The built-in type and facets a number or string has by its JSON Schema tags. */
export function jsonRestriction(
  kind: "number" | "string" | "boolean",
  tags: JsonTags,
): JsonRestriction {
  switch (kind) {
    case "number":
      return numberRestriction(tags);
    case "string":
      return stringRestriction(tags);
    case "boolean":
      return { base: "boolean", facets: [], innerPatterns: [], problems: [] };
  }
}

// --- patterns ---------------------------------------------------------------

/** Characters that need a backslash in an XSD regular expression. */
const XSD_META: ReadonlySet<string> = new Set("\\|.-^?*+{}()[]");

function literal(char: string, inClass: boolean): string {
  // `-` and `^` are literal in a class unless they could start a range or a negation.
  if (inClass && char !== "\\" && char !== "[" && char !== "]" && char !== "-" && char !== "^") {
    return char;
  }
  return XSD_META.has(char) ? `\\${char}` : char;
}

/** The character a `\u`, `\u{…}` or `\x` escape at `index` (after the backslash) stands for, and its length. */
function codeEscape(pattern: string, index: number): [string, number] | undefined {
  const rest = pattern.slice(index);
  const match = /^(?:u\{([\dA-Fa-f]{1,6})\}|u([\dA-Fa-f]{4})|x([\dA-Fa-f]{2}))/.exec(rest);
  const hex = match?.[1] ?? match?.[2] ?? match?.[3];
  if (match === null || hex === undefined) {
    return undefined;
  }
  const code = Number.parseInt(hex, 16);
  // Characters XML cannot hold cannot be in a pattern facet either.
  const allowed =
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff);
  return allowed ? [String.fromCodePoint(code), match[0].length] : undefined;
}

/** The index of the `)` closing the group that opens at `start`, skipping escapes and classes. */
function closingParen(text: string, start: number): number | undefined {
  let depth = 0;
  let inClass = false;
  for (let index = start; index < text.length; index++) {
    const char = text.charAt(index);
    if (char === "\\") {
      index++;
    } else if (inClass) {
      inClass = char !== "]";
    } else if (char === "[") {
      inClass = true;
    } else if (char === "(") {
      depth++;
    } else if (char === ")") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return undefined;
}

/**
 * XSD patterns that must all match, for an ECMAScript one. Besides what
 * {@link toXsdPattern} reads, this reads patterns that must all match written
 * as lookaheads, `^(?=(?:A)$)(?=(?:B)$)(?:C)$`, as @xmlez/xsd-codegen writes
 * the patterns of several derivation steps.
 */
export function toXsdPatternSteps(pattern: string): string[] | undefined {
  const steps: string[] = [];
  let rest = pattern;
  while (rest.startsWith("^(?=")) {
    const close = closingParen(rest, 1);
    const inner = close === undefined ? undefined : rest.slice(4, close);
    if (close === undefined || inner === undefined || !inner.endsWith("$")) {
      return undefined;
    }
    const step = toXsdPattern(`^${inner}`);
    if (step === undefined) {
      return undefined;
    }
    steps.push(step);
    rest = `^${rest.slice(close + 1)}`;
  }
  const last = toXsdPattern(rest);
  return last === undefined ? undefined : [...steps, last];
}

/** Whether the group opened at the start of `xsd` closes at its end. */
function wrappedInGroup(xsd: string): boolean {
  return xsd.startsWith("(") && closingParen(xsd, 0) === xsd.length - 1;
}

/**
 * An ECMAScript regular expression, which JSON Schema searches for anywhere
 * in a value, as an XSD one, which must match the whole value; `undefined`
 * when it uses what XSD cannot say (lookarounds, backreferences, word
 * boundaries, lazy quantifiers, anchors inside it, `\w` and `\s`, which XSD
 * reads differently).
 */
export function toXsdPattern(pattern: string): string | undefined {
  const anchoredStart = pattern.startsWith("^");
  let end = pattern.length;
  let backslashes = 0;
  for (let index = end - 2; index >= 0 && pattern.charAt(index) === "\\"; index--) {
    backslashes++;
  }
  const anchoredEnd = pattern.endsWith("$") && backslashes % 2 === 0 && end > 0;
  if (anchoredEnd) {
    end--;
  }
  const body = pattern.slice(anchoredStart ? 1 : 0, Math.max(end, anchoredStart ? 1 : 0));
  let out = "";
  let inClass = false;
  let classEmpty = false;
  let depth = 0;
  let alternation = false;
  let afterQuantifier = false;
  for (let index = 0; index < body.length; index++) {
    const char = body.charAt(index);
    const quantified = afterQuantifier;
    afterQuantifier = false;
    if (char === "\\") {
      classEmpty = false;
      const next = body.charAt(index + 1);
      if ("dDnrt".includes(next) && next !== "") {
        out += `\\${next}`;
        index++;
      } else if (next === "p" || next === "P") {
        const match = /^[pP]\{([A-Z][a-z]?)\}/.exec(body.slice(index + 1));
        if (match === null) {
          return undefined;
        }
        out += `\\${match[0]}`;
        index += match[0].length;
      } else if (next === "u" || next === "x") {
        const escaped = codeEscape(body, index + 1);
        if (escaped === undefined) {
          return undefined;
        }
        out += literal(escaped[0], inClass);
        index += escaped[1];
      } else if (next !== "" && !/[\dA-Za-z]/.test(next)) {
        // An escaped punctuation character stands for itself.
        out += literal(next, inClass);
        index++;
      } else {
        return undefined;
      }
    } else if (inClass) {
      if (char === "]") {
        // `[]` matches nothing and `[^]` anything in ECMAScript; XSD has neither.
        if (classEmpty) {
          return undefined;
        }
        inClass = false;
        out += char;
      } else {
        out += char === "[" ? "\\[" : char;
        classEmpty = false;
      }
    } else if (char === "[") {
      inClass = true;
      classEmpty = true;
      if (body.charAt(index + 1) === "^") {
        out += "[^";
        index++;
      } else {
        out += "[";
      }
    } else if (char === "(") {
      if (body.startsWith("(?:", index)) {
        index += 2;
      } else if (body.charAt(index + 1) === "?") {
        return undefined;
      }
      depth++;
      out += "(";
    } else if (char === ")") {
      depth--;
      out += ")";
    } else if (char === "|") {
      alternation ||= depth === 0;
      out += "|";
    } else if (char === "^" || char === "$") {
      return undefined;
    } else if (char === "*" || char === "+" || char === "?") {
      if (char === "?" && quantified) {
        return undefined;
      }
      out += char;
      afterQuantifier = true;
    } else if (char === "{") {
      const match = /^\{\d+(,\d*)?\}/.exec(body.slice(index));
      if (match === null) {
        out += "\\{";
      } else {
        out += match[0];
        index += match[0].length - 1;
        afterQuantifier = true;
      }
    } else if (char === "}") {
      out += "\\}";
    } else {
      out += char;
    }
  }
  // `^a|b$` anchors each alternative, not the whole.
  if (inClass || depth !== 0 || (alternation && (anchoredStart || anchoredEnd))) {
    return undefined;
  }
  if (anchoredStart && anchoredEnd) {
    return wrappedInGroup(out) ? out.slice(1, -1) : out;
  }
  const group = wrappedInGroup(out) ? out : `(${out})`;
  return `${anchoredStart ? "" : ".*"}${group}${anchoredEnd ? "" : ".*"}`;
}

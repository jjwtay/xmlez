/** Reads the JSON Schema JSDoc tags (`@minimum`, `@pattern`, `@default` …) of a field. */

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

/** A list of integers as JSON. */
const INTEGERS = /^\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]$/;

const isRounded = (integer: string): boolean => !Number.isSafeInteger(Number(integer));

/** Integers in a tag that `JSON.parse` would round, as their texts. */
function exactIntegers(text: string): string | string[] | undefined {
  const trimmed = text.trim();
  if (/^-?\d+$/.test(trimmed)) {
    return isRounded(trimmed) ? trimmed : undefined;
  }
  if (!INTEGERS.test(trimmed)) {
    return undefined;
  }
  const items = trimmed
    .slice(1, -1)
    .split(",")
    .map((item) => item.trim());
  return items.some(isRounded) ? items : undefined;
}

/** A JSON value in a tag, or the text itself when it is not JSON (as ts-json-schema-generator reads it). */
function jsonValue(text: string): unknown {
  const integers = exactIntegers(text);
  if (integers !== undefined) {
    return integers;
  }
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

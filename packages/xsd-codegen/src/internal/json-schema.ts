import { jsonRestriction, readJsonTags } from "@xmlez/xsd";

import { type SimpleInfo, numberType } from "./simple.js";
import { isNumber } from "./values.js";

/**
 * JSDoc tags read by ts-json-schema-generator
 * (https://github.com/vega/ts-json-schema-generator), so that a JSON Schema
 * generated from the declarations checks what the XML Schema checks.
 */

/** Escapes that only XSD regular expressions have, or that ECMAScript reads otherwise. */
const UNPORTABLE_ESCAPES: ReadonlySet<string> = new Set(["i", "I", "c", "C", "w", "W", "p", "P"]);

/**
 * An XSD regular expression as an ECMAScript one, without the anchors XSD
 * implies; `undefined` when it uses what ECMAScript cannot say the same way.
 */
export function translatePattern(pattern: string): string | undefined {
  let out = "";
  let inClass = false;
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern.charAt(index);
    if (char === "\\") {
      const next = pattern.charAt(index + 1);
      if (next === "" || UNPORTABLE_ESCAPES.has(next)) {
        return undefined;
      }
      // `\-` is an error outside a class in Unicode-mode ECMAScript.
      out += next === "-" && !inClass ? "-" : `\\${next}`;
      index++;
    } else if (inClass) {
      // An unescaped `[` in a class starts a class subtraction.
      if (char === "[") {
        return undefined;
      }
      inClass = char !== "]";
      out += char;
    } else if (char === "[") {
      inClass = true;
      out += char;
      if (pattern.charAt(index + 1) === "^") {
        out += "^";
        index++;
      }
    } else {
      // `^` and `$` are ordinary characters in XSD.
      out += char === "^" || char === "$" ? `\\${char}` : char;
    }
  }
  return inClass ? undefined : out;
}

/** Whether `text` can follow a tag name in a JSDoc comment and be read back unchanged. */
function safeTagText(text: string): boolean {
  return !/\*\/|[\r\n]|\s@|\{@/.test(text);
}

/** One `@pattern` for patterns that must each match, any of several in a step. */
function patternTag(steps: readonly (readonly string[])[]): string[] {
  const translated = steps.flatMap((step) => {
    const alternatives = step.map(translatePattern);
    if (alternatives.some((alternative) => alternative === undefined)) {
      // Leaving a step out only lets more values through.
      return [];
    }
    return [
      alternatives.length === 1
        ? (alternatives[0] ?? "")
        : alternatives.map((alternative) => `(?:${alternative ?? ""})`).join("|"),
    ];
  });
  const last = translated.at(-1);
  if (last === undefined) {
    return [];
  }
  const lookaheads = translated
    .slice(0, -1)
    .map((step) => `(?=(?:${step})$)`)
    .join("");
  const text = `^${lookaheads}(?:${last})$`;
  return safeTagText(text) ? [`@pattern ${text}`] : [];
}

function tag(name: string, value: number | undefined): string[] {
  return value === undefined ? [] : [`@${name} ${String(value)}`];
}

/** Tags for the facets of a simple type: on its alias, or on a property of an inline or built-in type. */
export function constraintTags(info: SimpleInfo): string[] {
  const constraints = info.constraints;
  if (constraints === undefined) {
    return [];
  }
  if (info.list === true) {
    return [...tag("minItems", constraints.minLength), ...tag("maxItems", constraints.maxLength)];
  }
  if ((info.literals?.length ?? 0) > 0) {
    // The type is a union with literals, which the bounds do not describe.
    return [];
  }
  switch (info.category) {
    case "number":
      if (numberType(info) === "decimal") {
        // The value is a string, which JSON Schema has no bounds for.
        return [];
      }
      return [
        ...(constraints.integer === true ? ["@asType integer"] : []),
        ...tag("minimum", constraints.minimum),
        ...tag("exclusiveMinimum", constraints.exclusiveMinimum),
        ...tag("maximum", constraints.maximum),
        ...tag("exclusiveMaximum", constraints.exclusiveMaximum),
      ];
    case "string":
      return [
        ...tag("minLength", constraints.minLength),
        ...tag("maxLength", constraints.maxLength),
        ...patternTag(constraints.patterns ?? []),
      ];
    case "boolean":
      return [];
  }
}

/** A number as JSON: with every digit where the type keeps them, and a decimal as a string. */
function numberJson(text: string, info: SimpleInfo): string | undefined {
  const type = numberType(info);
  if (type !== "number") {
    if (!isNumber(info, text)) {
      return undefined;
    }
    return type === "bigint" ? String(BigInt(text)) : JSON.stringify(text);
  }
  const number = Number(text);
  return text.trim() === "" || !Number.isFinite(number) ? undefined : JSON.stringify(number);
}

/** One value of a simple type as JSON, or `undefined` when the type cannot hold it. */
function itemJson(text: string, info: SimpleInfo): string | undefined {
  if (info.literals?.includes(text) === true) {
    return JSON.stringify(text);
  }
  switch (info.category) {
    case "number":
      return numberJson(text, info);
    case "boolean":
      return text === "true" || text === "1"
        ? "true"
        : text === "false" || text === "0"
          ? "false"
          : undefined;
    case "string":
      return JSON.stringify(text);
  }
}

/** A `@default` or `@const` tag for a value written in the schema, typed as the property is. */
export function valueTag(name: "default" | "const", text: string, info: SimpleInfo): string[] {
  const items =
    info.list === true
      ? text
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((item) => itemJson(item, info))
      : [itemJson(info.category === "string" ? text : text.trim(), info)];
  if (items.includes(undefined)) {
    return [];
  }
  const json = info.list === true ? `[${items.join(",")}]` : items.join("");
  return safeTagText(json) ? [`@${name} ${json}`] : [];
}

/** `@minItems` and `@maxItems` for a repeated element. */
export function occursTags(min: number, max: number): string[] {
  return [
    ...(min >= 1 ? [`@minItems ${String(min)}`] : []),
    ...(Number.isFinite(max) ? [`@maxItems ${String(max)}`] : []),
  ];
}

// --- what generateXsd reads back ---------------------------------------------

/** Tags as xml-docs gives them to generateXsd: a name and the text after it. */
function annotationsOf(tags: readonly string[]): { name: string; text: string }[] {
  return tags.map((text) => {
    const match = /^@(\S+)\s*(.*)$/s.exec(text);
    return { name: match?.[1] ?? "", text: match?.[2] ?? "" };
  });
}

interface FacetLike {
  readonly kind: string;
  readonly value?: unknown;
}

/**
 * The built-in type and facets `generateXsd` from `@xmlez/xsd` writes for a
 * value of the type `info` with these tags, or `undefined` when it cannot write
 * them as one restriction.
 */
export function xsdFromJson(
  info: SimpleInfo,
  tags: readonly string[],
): { readonly base: string; readonly facets: readonly FacetLike[] } | undefined {
  const kind =
    info.category === "number" && numberType(info) === "decimal" ? "decimal" : info.category;
  const written = jsonRestriction(kind, readJsonTags(annotationsOf(tags)));
  return written.problems.length > 0 || written.innerPatterns.length > 0 ? undefined : written;
}

/** The `default` or `fixed` value `generateXsd` writes for these tags. */
export function valueFromJson(
  tags: readonly string[],
  name: "default" | "const",
): string | undefined {
  return readJsonTags(annotationsOf(tags))[name];
}

/** Whether two lists hold the same facets, in any order. */
export function sameFacets(a: readonly FacetLike[], b: readonly FacetLike[]): boolean {
  const key = (facet: FacetLike): string =>
    `${facet.kind}=${"value" in facet ? String(facet.value) : ""}`;
  const left = a.map(key).toSorted();
  const right = b.map(key).toSorted();
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

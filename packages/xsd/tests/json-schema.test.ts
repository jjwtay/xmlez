import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { generateXsdFromFiles, loadSchemaSet, type GenerateXsdResult } from "@xmlez/xsd";

const TEMP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".tmp");

/** Writes `source` as a module and generates schemas from it. */
async function generateFrom(source: string): Promise<GenerateXsdResult> {
  await mkdir(TEMP_ROOT, { recursive: true });
  const dir = await mkdtemp(path.join(TEMP_ROOT, "json-"));
  const file = path.join(dir, "model.ts");
  await writeFile(file, source);
  return generateXsdFromFiles({ files: [file], adapter: fastXmlParserAdapter });
}

/** The single document's XML, without the whitespace between tags. */
function compact(result: GenerateXsdResult): string {
  const [document] = result.documents;
  return (document?.xml ?? "").replaceAll(/>\s+</g, "><");
}

const ORDER = String.raw`
/**
 * @xmlRoot order
 * @xmlNamespace urn:o o
 */
export interface Order {
  /** @xmlKind */
  readonly kind: "order";
  /**
   * @asType integer
   * @minimum 1
   */
  readonly count: number;
  /**
   * @asType integer
   * @minimum 0
   * @maximum 255
   */
  readonly small?: number;
  /**
   * @asType integer
   * @minimum 1
   * @maximum 10
   */
  readonly rating: number;
  /**
   * @minimum 0
   * @exclusiveMaximum 1000
   * @default 1.5
   */
  readonly price: number;
  /** @multipleOf 0.01 */
  readonly amount: number;
  /**
   * @minItems 2
   * @maxItems 5
   */
  readonly line: readonly string[];
  /** @minItems 0 */
  readonly note: readonly string[];
  /**
   * @minLength 8
   * @maxLength 8
   * @pattern ^(?:[A-Z]{3}-\d{4})$
   */
  readonly sku: string;
  /** @pattern ab?c */
  readonly part: string;
  /** @format date-time */
  readonly at: string;
  /** @format uri */
  readonly link?: string;
  /** @maximum 50 */
  readonly percent: Percent;
  readonly code: Code;
  /** @xmlTokens */
  readonly tags?: Tags;
  /**
   * @xmlAttribute
   * @const "EUR"
   */
  readonly currency?: string;
  /**
   * @xmlAttribute
   * @default false
   */
  readonly rush?: boolean;
  /**
   * @xmlAttribute
   * @default [1, 2]
   */
  readonly pair?: Numbers;
  /**
   * @xmlAttribute
   * @pattern (?<=a)b
   */
  readonly bad?: string;
}

/**
 * @minLength 2
 * @maxLength 4
 * @pattern ^(?:[a-z$^]+)$
 */
export type Code = string;

/**
 * @asType integer
 * @minimum 0
 * @maximum 100
 */
export type Percent = number;

/** @maxItems 3 */
export type Tags = readonly string[];

export type Numbers = readonly number[];
`;

describe("JSON Schema tags in generateXsd", () => {
  it("picks the built-in integer type the bounds describe", async () => {
    const xml = compact(await generateFrom(ORDER));
    expect(xml).toContain(`<xs:element name="count" type="xs:positiveInteger"/>`);
    expect(xml).toContain(`<xs:element name="small" type="xs:unsignedByte" minOccurs="0"/>`);
    expect(xml).toContain(
      `<xs:element name="rating"><xs:simpleType><xs:restriction base="xs:positiveInteger"><xs:maxInclusive value="10"/></xs:restriction></xs:simpleType></xs:element>`,
    );
    expect(xml).toContain(
      `<xs:simpleType name="Percent"><xs:restriction base="xs:nonNegativeInteger"><xs:maxInclusive value="100"/></xs:restriction></xs:simpleType>`,
    );
  });

  it("writes bounds, digits and defaults of numbers", async () => {
    const xml = compact(await generateFrom(ORDER));
    expect(xml).toContain(
      `<xs:element name="price" default="1.5"><xs:simpleType><xs:restriction base="xs:double"><xs:minInclusive value="0"/><xs:maxExclusive value="1000"/></xs:restriction></xs:simpleType></xs:element>`,
    );
    expect(xml).toContain(
      `<xs:element name="amount"><xs:simpleType><xs:restriction base="xs:decimal"><xs:fractionDigits value="2"/></xs:restriction></xs:simpleType></xs:element>`,
    );
    // Facets on a property of a named type restrict that type.
    expect(xml).toContain(
      `<xs:element name="percent"><xs:simpleType><xs:restriction base="o:Percent"><xs:maxInclusive value="50"/></xs:restriction></xs:simpleType></xs:element>`,
    );
  });

  it("writes item counts as occurrences and list lengths", async () => {
    const xml = compact(await generateFrom(ORDER));
    expect(xml).toContain(`<xs:element name="line" type="xs:string" minOccurs="2" maxOccurs="5"/>`);
    expect(xml).toContain(
      `<xs:element name="note" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>`,
    );
    expect(xml).toContain(
      `<xs:simpleType name="Tags"><xs:restriction><xs:simpleType><xs:list itemType="xs:string"/></xs:simpleType><xs:maxLength value="3"/></xs:restriction></xs:simpleType>`,
    );
  });

  it("writes lengths, patterns and formats of strings", async () => {
    const xml = compact(await generateFrom(ORDER));
    expect(xml).toContain(
      `<xs:element name="sku"><xs:simpleType><xs:restriction base="xs:string"><xs:length value="8"/><xs:pattern value="[A-Z]{3}-\\d{4}"/></xs:restriction></xs:simpleType></xs:element>`,
    );
    // An unanchored ECMAScript pattern matches anywhere; XSD patterns match the whole value.
    expect(xml).toContain(`<xs:pattern value=".*(ab?c).*"/>`);
    expect(xml).toContain(
      `<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:minLength value="2"/><xs:maxLength value="4"/><xs:pattern value="[a-z$^]+"/></xs:restriction></xs:simpleType>`,
    );
    expect(xml).toContain(`<xs:element name="at" type="xs:dateTime"/>`);
    expect(xml).toContain(`<xs:element name="link" type="xs:anyURI" minOccurs="0"/>`);
  });

  it("writes defaults and fixed values in the schema's lexical form", async () => {
    const xml = compact(await generateFrom(ORDER));
    expect(xml).toContain(`<xs:attribute name="currency" type="xs:string" fixed="EUR"/>`);
    expect(xml).toContain(`<xs:attribute name="rush" type="xs:boolean" default="false"/>`);
    expect(xml).toContain(`<xs:attribute name="pair" type="o:Numbers" default="1 2"/>`);
  });

  it("reports patterns XSD cannot say, and writes schemas that load", async () => {
    const result = await generateFrom(ORDER);
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      `type Order, attribute bad: @pattern "(?<=a)b" cannot be written as an XSD pattern`,
    ]);
    expect(compact(result)).toContain(`<xs:attribute name="bad" type="xs:string"/>`);
    const [document] = result.documents;
    const set = await loadSchemaSet("main.xsd", {
      adapter: fastXmlParserAdapter,
      load: () => document?.xml ?? "",
    });
    expect(set.diagnostics).toEqual([]);
  });

  it("writes patterns that must all match as nested restrictions", async () => {
    const result = await generateFrom(String.raw`
/** @pattern ^(?=(?:[a-z]+)$)(?=(?:.{2,4})$)(?:[a-c]+)$ */
export type Short = string;
`);
    expect(result.diagnostics).toEqual([]);
    expect(compact(result)).toContain(
      `<xs:simpleType name="Short"><xs:restriction><xs:simpleType><xs:restriction><xs:simpleType><xs:restriction base="xs:string"><xs:pattern value="[a-z]+"/></xs:restriction></xs:simpleType><xs:pattern value=".{2,4}"/></xs:restriction></xs:simpleType><xs:pattern value="[a-c]+"/></xs:restriction></xs:simpleType>`,
    );
  });

  it("reads JSON Schema tags beside @xsd* tags that say other things", async () => {
    const xml = compact(
      await generateFrom(`
/** @xmlRoot thing */
export interface Thing {
  /** @xmlKind */
  readonly kind: "thing";
  /**
   * @asType integer
   * @minimum 1
   * @xsdAttributes default=01
   */
  readonly count: number;
}

/**
 * @maxLength 4
 * @xsdSimpleType Short
 */
export type Short = string;
`),
    );
    expect(xml).toContain(`<xs:element name="count" type="xs:positiveInteger" default="01"/>`);
    expect(xml).toContain(
      `<xs:simpleType name="Short"><xs:restriction base="xs:string"><xs:maxLength value="4"/></xs:restriction></xs:simpleType>`,
    );
  });

  it("leaves JSON Schema tags to @xsd* tags that say the same", async () => {
    const xml = compact(
      await generateFrom(`
/** @xmlRoot thing */
export interface Thing {
  /** @xmlKind */
  readonly kind: "thing";
  /**
   * @asType integer
   * @minimum 1
   * @xsdAttributes type="xs:int"
   */
  readonly count: number;
}

/**
 * @maxLength 4
 * @xsdSimpleType Short
 * @xsdFacets maxLength="5"
 */
export type Short = string;
`),
    );
    expect(xml).toContain(`<xs:element name="count" type="xs:int"/>`);
    expect(xml).toContain(
      `<xs:simpleType name="Short"><xs:restriction base="xs:string"><xs:maxLength value="5"/></xs:restriction></xs:simpleType>`,
    );
  });

  it("keeps the digits of integers that number cannot hold", async () => {
    const xml = compact(
      await generateFrom(`
/** @xmlRoot thing */
export interface Thing {
  /** @xmlKind */
  readonly kind: "thing";
  /**
   * @xmlAttribute
   * @default 9007199254740993
   */
  readonly a?: bigint;
  /**
   * @xmlAttribute
   * @const -123456789012345678901234567890
   */
  readonly b?: bigint;
  /**
   * @xmlAttribute
   * @default [1, 9007199254740993]
   */
  readonly c?: readonly bigint[];
  /**
   * @xmlAttribute
   * @default [1, 2]
   */
  readonly d?: readonly bigint[];
}
`),
    );
    expect(xml).toContain('name="a" type="xs:integer" default="9007199254740993"');
    expect(xml).toContain('fixed="-123456789012345678901234567890"');
    expect(xml).toContain('name="c" default="1 9007199254740993"');
    expect(xml).toContain('name="d" default="1 2"');
  });
});

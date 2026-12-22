import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsd, loadSchemaSet, type SchemaSet } from "@xmlez/xsd";
import { createGenerator } from "ts-json-schema-generator";
import { describe, expect, expectTypeOf, it } from "vitest";

import { generateTypes, type CodegenOptions, type CodegenStyle } from "@xmlez/xsd-codegen";

import { createTestProject } from "./helpers.js";

const ORDER_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:o="urn:o"
    targetNamespace="urn:o" elementFormDefault="qualified">
  <xs:element name="order" type="o:Order"/>
  <xs:complexType name="Order">
    <xs:sequence>
      <xs:element name="count" type="xs:positiveInteger"/>
      <xs:element name="small" type="xs:unsignedByte" minOccurs="0"/>
      <xs:element name="price" default="1.5">
        <xs:simpleType>
          <xs:restriction base="xs:decimal">
            <xs:minInclusive value="0"/>
            <xs:maxExclusive value="1000"/>
          </xs:restriction>
        </xs:simpleType>
      </xs:element>
      <xs:element name="code" type="o:Code" maxOccurs="unbounded"/>
      <xs:element name="line" type="xs:string" minOccurs="2" maxOccurs="5"/>
      <xs:element name="sku">
        <xs:simpleType>
          <xs:restriction base="xs:string">
            <xs:length value="8"/>
            <xs:pattern value="[A-Z]{3}-\\d{4}"/>
          </xs:restriction>
        </xs:simpleType>
      </xs:element>
      <xs:element name="tags" type="o:Tags" minOccurs="0"/>
      <xs:element name="hash" minOccurs="0">
        <xs:simpleType>
          <xs:restriction base="xs:hexBinary"><xs:length value="4"/></xs:restriction>
        </xs:simpleType>
      </xs:element>
      <xs:element name="name" minOccurs="0">
        <xs:simpleType>
          <xs:restriction base="xs:string"><xs:pattern value="\\i\\c*"/></xs:restriction>
        </xs:simpleType>
      </xs:element>
      <xs:element name="size" type="o:Size" minOccurs="0"/>
    </xs:sequence>
    <xs:attribute name="currency" type="xs:string" fixed="EUR"/>
    <xs:attribute name="rush" type="xs:boolean" default="false"/>
    <xs:attribute name="priority" type="xs:int" default="3"/>
    <xs:attribute name="short" type="o:ShortCode"/>
    <xs:attribute name="either">
      <xs:simpleType>
        <xs:restriction base="xs:string">
          <xs:pattern value="a$"/>
          <xs:pattern value="^b"/>
        </xs:restriction>
      </xs:simpleType>
    </xs:attribute>
  </xs:complexType>
  <xs:simpleType name="Code">
    <xs:restriction base="xs:string">
      <xs:minLength value="2"/>
      <xs:maxLength value="4"/>
      <xs:pattern value="[a-z$^]+"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="ShortCode">
    <xs:restriction base="o:Code">
      <xs:maxLength value="3"/>
      <xs:pattern value="[a-c]+"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="Tags">
    <xs:restriction>
      <xs:simpleType><xs:list itemType="xs:token"/></xs:simpleType>
      <xs:maxLength value="3"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="Size">
    <xs:restriction base="xs:string">
      <xs:enumeration value="S"/>
      <xs:enumeration value="L"/>
    </xs:restriction>
  </xs:simpleType>
</xs:schema>`;

async function schemaSet(xml: string): Promise<SchemaSet> {
  return loadSchemaSet("main.xsd", { adapter: fastXmlParserAdapter, load: () => xml });
}

/** Writes `code` to a project and runs ts-json-schema-generator over it. */
async function jsonSchema(code: string): Promise<Record<string, unknown>> {
  const project = await createTestProject({ "model.ts": code });
  const schema = createGenerator({
    path: project.file("model.ts"),
    type: "*",
    skipTypeCheck: true,
  }).createSchema("*");
  const definitions: unknown = schema.definitions;
  if (typeof definitions !== "object" || definitions === null) {
    throw new Error("no definitions");
  }
  return { ...definitions };
}

describe("JSON Schema annotations", () => {
  it("tags built-in integer types with their type and bounds", async () => {
    const { code } = generateTypes(await schemaSet(ORDER_XSD));
    expect(code).toContain(`  /**
   * @xmlInteger
   * @asType integer
   * @minimum 1
   */
  readonly count: number;`);
    expect(code).toContain(`  /**
   * @xmlInteger
   * @asType integer
   * @minimum 0
   * @maximum 255
   */
  readonly small?: number;`);
  });

  it("tags facets of inline simple types on the property", async () => {
    const { code } = generateTypes(await schemaSet(ORDER_XSD));
    expect(code).toContain(`  /**
   * @minimum 0
   * @exclusiveMaximum 1000
   * @default 1.5
   */
  readonly price: number;`);
    expect(code).toContain(`  /**
   * @minLength 8
   * @maxLength 8
   * @pattern ^(?:[A-Z]{3}-\\d{4})$
   */
  readonly sku: string;`);
    // hexBinary lengths count octets, two characters each.
    expect(code).toContain(`  /**
   * @minLength 8
   * @maxLength 8
   */
  readonly hash?: string;`);
    // XML name escapes have no ECMAScript equivalent: the pattern is left out.
    expect(code).toContain(`  readonly name?: string;`);
    expect(code).not.toContain("\\i");
    // Patterns of one step are alternatives; ^ and $ are literal characters in XSD.
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @pattern ^(?:(?:a\\$)|(?:\\^b))$
   */
  readonly either?: string;`);
  });

  it("tags facets of named simple types on their alias, inherited ones included", async () => {
    const { code } = generateTypes(await schemaSet(ORDER_XSD));
    expect(code).toContain(`/**
 * @minLength 2
 * @maxLength 4
 * @pattern ^(?:[a-z$^]+)$
 */
export type Code = string;`);
    expect(code).toContain(`/**
 * @minLength 2
 * @maxLength 3
 * @pattern ^(?=(?:[a-z$^]+)$)(?:[a-c]+)$
 */
export type ShortCode = string;`);
    expect(code).toContain(`/** @maxItems 3 */
export type Tags = readonly string[];`);
    expect(code).toContain(`export type Size = "S" | "L";`);
    expect(code).toContain(`  /** @xmlAttribute */
  readonly short?: ShortCode;`);
    expect(code).toContain(`  readonly tags?: Tags;`);
    expect(code).toContain(`  readonly size?: Size;`);
  });

  it("tags occurrence bounds on repeated elements", async () => {
    const { code } = generateTypes(await schemaSet(ORDER_XSD));
    expect(code).toContain(`  /** @minItems 1 */
  readonly code: readonly Code[];`);
    expect(code).toContain(`  /**
   * @minItems 2
   * @maxItems 5
   */
  readonly line: readonly string[];`);
  });

  it("tags default and fixed values, typed as the property is", async () => {
    const { code } = generateTypes(await schemaSet(ORDER_XSD));
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @const "EUR"
   */
  readonly currency?: string;`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @default false
   */
  readonly rush?: boolean;`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @xmlInteger
   * @asType integer
   * @minimum -2147483648
   * @maximum 2147483647
   * @default 3
   */
  readonly priority?: number;`);
  });

  it("does not tag value facets on repeated elements", async () => {
    const { code } = generateTypes(
      await schemaSet(`<xs:schema xmlns:xs="${XSD_NAMESPACE}">
        <xs:element name="root">
          <xs:complexType>
            <xs:sequence>
              <xs:element name="n" type="xs:positiveInteger" minOccurs="0" maxOccurs="unbounded"/>
            </xs:sequence>
          </xs:complexType>
        </xs:element>
      </xs:schema>`),
    );
    expect(code).toContain(`  readonly n?: readonly number[];`);
    expect(code).not.toContain("@minimum");
  });

  it("writes no JSON Schema tags with jsonSchema: false", async () => {
    expectTypeOf<CodegenOptions["jsonSchema"]>().toEqualTypeOf<boolean | undefined>();
    const set = await schemaSet(ORDER_XSD);
    const { code } = generateTypes(set, { jsonSchema: false });
    expect(code).not.toMatch(
      /@(asType|minimum|exclusiveMinimum|maximum|exclusiveMaximum|minLength|maxLength|minItems|maxItems|pattern|default|const)\b/,
    );
    // The declarations are otherwise unchanged.
    expect(code).toContain(`export interface OrderType {`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @xmlInteger
   */
  readonly priority?: number;`);
    expect(code).toContain(`  /** @xmlInteger */
  readonly count: number;`);
    expect(code).toContain(`export type Code = string;`);
  });

  it("translates patterns, leaving out what ECMAScript reads differently", async () => {
    const { code } = generateTypes(
      await schemaSet(`<xs:schema xmlns:xs="${XSD_NAMESPACE}">
        <xs:simpleType name="Dashed">
          <xs:restriction base="xs:string"><xs:pattern value="[0-9]+\\-[a-z\\-]+"/></xs:restriction>
        </xs:simpleType>
        <xs:simpleType name="Consonants">
          <xs:restriction base="xs:string"><xs:pattern value="[a-z-[aeiou]]+"/></xs:restriction>
        </xs:simpleType>
        <xs:simpleType name="Word">
          <xs:restriction base="xs:string"><xs:pattern value="\\w+"/></xs:restriction>
        </xs:simpleType>
        <xs:simpleType name="Letters">
          <xs:restriction base="xs:string"><xs:pattern value="\\p{L}+"/></xs:restriction>
        </xs:simpleType>
      </xs:schema>`),
    );
    expect(code).toContain(`/** @pattern ^(?:[0-9]+-[a-z\\-]+)$ */
export type Dashed = string;`);
    expect(code).toContain(`\nexport type Consonants = string;`);
    expect(code).toContain(`\nexport type Word = string;`);
    expect(code).toContain(`\nexport type Letters = string;`);
  });

  it("reads fractionDigits 0 as an integer and keeps values a type cannot hold out", async () => {
    const { code } = generateTypes(
      await schemaSet(`<xs:schema xmlns:xs="${XSD_NAMESPACE}">
        <xs:simpleType name="Whole">
          <xs:restriction base="xs:decimal"><xs:fractionDigits value="0"/></xs:restriction>
        </xs:simpleType>
        <xs:simpleType name="Numbers"><xs:list itemType="xs:int"/></xs:simpleType>
        <xs:attribute name="scale" type="xs:double" default="2.5"/>
        <xs:element name="root">
          <xs:complexType>
            <xs:attribute ref="scale"/>
            <xs:attribute name="limit" type="xs:double" default="INF"/>
            <xs:attribute name="pair" type="Numbers" default="1 2"/>
            <xs:attribute name="on" type="xs:boolean" fixed="1"/>
          </xs:complexType>
        </xs:element>
      </xs:schema>`),
    );
    expect(code).toContain(`/** @asType integer */
export type Whole = number;`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @default 2.5
   */
  readonly scale?: number;`);
    expect(code).toContain(`  /** @xmlAttribute */
  readonly limit?: number;`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @xmlInteger
   * @default [1,2]
   */
  readonly pair?: Numbers;`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @const true
   */
  readonly on?: boolean;`);
  });

  it("adds up the occurrences of an element that appears more than once", async () => {
    const { code } = generateTypes(
      await schemaSet(`<xs:schema xmlns:xs="${XSD_NAMESPACE}">
        <xs:element name="root">
          <xs:complexType>
            <xs:sequence>
              <xs:element name="a" type="xs:string"/>
              <xs:element name="b" type="xs:string" minOccurs="0"/>
              <xs:element name="a" type="xs:string" maxOccurs="2"/>
            </xs:sequence>
          </xs:complexType>
        </xs:element>
      </xs:schema>`),
    );
    expect(code).toContain(`  /**
   * @minItems 2
   * @maxItems 3
   */
  readonly a: readonly string[];`);
  });

  it.each<CodegenStyle>(["interface", "type", "class"])(
    "gives ts-json-schema-generator the schema's constraints (%s)",
    async (style) => {
      const definitions = await jsonSchema(
        generateTypes(await schemaSet(ORDER_XSD), { style }).code,
      );
      expect(definitions["Order"]).toMatchObject({
        properties: {
          count: { type: "integer", minimum: 1 },
          small: { type: "integer", minimum: 0, maximum: 255 },
          price: { type: "number", minimum: 0, exclusiveMaximum: 1000, default: 1.5 },
          code: { type: "array", minItems: 1, items: { $ref: "#/definitions/Code" } },
          line: { type: "array", minItems: 2, maxItems: 5 },
          sku: { type: "string", minLength: 8, maxLength: 8, pattern: "^(?:[A-Z]{3}-\\d{4})$" },
          hash: { type: "string", minLength: 8, maxLength: 8 },
          currency: { type: "string", const: "EUR" },
          rush: { type: "boolean", default: false },
          priority: { type: "integer", default: 3 },
        },
      });
      expect(definitions["Code"]).toEqual({
        type: "string",
        minLength: 2,
        maxLength: 4,
        pattern: "^(?:[a-z$^]+)$",
      });
      expect(definitions["Tags"]).toMatchObject({ type: "array", maxItems: 3 });
    },
  );

  it("gives the GPX 1.1 schema's ranges to ts-json-schema-generator", async () => {
    const xml = await readFile(new URL("fixtures/gpx.xsd", import.meta.url), "utf8");
    const definitions = await jsonSchema(generateTypes(await schemaSet(xml)).code);
    expect(definitions["LatitudeType"]).toMatchObject({
      type: "number",
      minimum: -90,
      maximum: 90,
    });
    expect(definitions["DegreesType"]).toMatchObject({
      type: "number",
      minimum: 0,
      exclusiveMaximum: 360,
    });
    expect(definitions["DgpsStationType"]).toMatchObject({
      type: "integer",
      minimum: 0,
      maximum: 1023,
    });
    expect(definitions["WptType"]).toMatchObject({
      properties: { sat: { type: "integer", minimum: 0 } },
    });
  });

  it("gives the GPX 1.0 schema's ranges to ts-json-schema-generator", async () => {
    const xml = await readFile(new URL("fixtures/gpx-1.0.xsd", import.meta.url), "utf8");
    const { code } = generateTypes(await schemaSet(xml));
    const definitions = await jsonSchema(code);
    expect(definitions["LongitudeType"]).toMatchObject({
      type: "number",
      minimum: -180,
      maximum: 180,
    });
    // Unlike in GPX 1.1, 360 itself is allowed.
    expect(definitions["DegreesType"]).toMatchObject({ type: "number", minimum: 0, maximum: 360 });
    expect(definitions["DgpsStationType"]).toMatchObject({
      type: "integer",
      minimum: 0,
      maximum: 1023,
    });
    // The pattern of an e-mail address uses \p{L}, which ECMAScript reads differently.
    expect(definitions["EmailType"]).toEqual({ type: "string" });
    expect(code).not.toContain("@pattern");
  });

  it("keeps the constraints from XSD to TypeScript and back, without roundTrip", async () => {
    const { code } = generateTypes(await schemaSet(ORDER_XSD));
    const project = await createTestProject({ "model.ts": code });
    const { model } = project.withProgram(["model.ts"], (program) => extractModel(program));
    const result = generateXsd(model, { adapter: fastXmlParserAdapter });
    expect(result.diagnostics).toEqual([]);
    const xml = (result.documents[0]?.xml ?? "").replaceAll(/>\s+</g, "><");
    expect(xml).toContain(`<xs:element name="count" type="xs:positiveInteger"/>`);
    expect(xml).toContain(`<xs:element name="small" type="xs:unsignedByte" minOccurs="0"/>`);
    expect(xml).toContain(
      `<xs:element name="price" default="1.5"><xs:simpleType><xs:restriction base="xs:double"><xs:minInclusive value="0"/><xs:maxExclusive value="1000"/></xs:restriction></xs:simpleType></xs:element>`,
    );
    expect(xml).toContain(`<xs:element name="line" type="xs:string" minOccurs="2" maxOccurs="5"/>`);
    expect(xml).toContain(
      `<xs:element name="sku"><xs:simpleType><xs:restriction base="xs:string"><xs:length value="8"/><xs:pattern value="[A-Z]{3}-\\d{4}"/></xs:restriction></xs:simpleType></xs:element>`,
    );
    expect(xml).toContain(`<xs:attribute name="currency" type="xs:string" fixed="EUR"/>`);
    expect(xml).toContain(`<xs:attribute name="priority" type="xs:int" default="3"/>`);
    expect(xml).toContain(
      `<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:minLength value="2"/><xs:maxLength value="4"/><xs:pattern value="[a-z$^]+"/></xs:restriction></xs:simpleType>`,
    );
    expect(xml).toContain(
      `<xs:simpleType name="ShortCode"><xs:restriction><xs:simpleType><xs:restriction base="xs:string"><xs:pattern value="[a-z$^]+"/></xs:restriction></xs:simpleType><xs:minLength value="2"/><xs:maxLength value="3"/><xs:pattern value="[a-c]+"/></xs:restriction></xs:simpleType>`,
    );
    expect(xml).toContain(
      `<xs:simpleType name="Tags"><xs:restriction><xs:simpleType><xs:list itemType="xs:string"/></xs:simpleType><xs:maxLength value="3"/></xs:restriction></xs:simpleType>`,
    );
    // And the schema it writes generates the same tags again.
    const again = generateTypes(
      await loadSchemaSet("again.xsd", { adapter: fastXmlParserAdapter, load: () => xml }),
    );
    expect(again.code).toContain(`/**
 * @minLength 2
 * @maxLength 3
 * @pattern ^(?=(?:[a-z$^]+)$)(?:[a-c]+)$
 */
export type ShortCode = string;`);
  });
});

describe("roundTrip with JSON Schema tags", () => {
  const PREFER_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:p="urn:p"
      targetNamespace="urn:p" elementFormDefault="qualified">
    <xs:element name="thing" type="p:Thing"/>
    <xs:complexType name="Thing">
      <xs:sequence>
        <xs:element name="count" type="xs:positiveInteger"/>
        <xs:element name="ratio" type="xs:decimal"/>
        <xs:element name="sku">
          <xs:simpleType>
            <xs:restriction base="xs:string"><xs:maxLength value="8"/></xs:restriction>
          </xs:simpleType>
        </xs:element>
      </xs:sequence>
      <xs:attribute name="rush" type="xs:boolean" default="false"/>
      <xs:attribute name="scale" type="xs:double" default="1.50"/>
      <xs:attribute name="code" type="p:Code"/>
    </xs:complexType>
    <xs:simpleType name="Code">
      <xs:restriction base="xs:string">
        <xs:minLength value="2"/>
        <xs:pattern value="[a-z]+"/>
      </xs:restriction>
    </xs:simpleType>
    <xs:simpleType name="Word">
      <xs:restriction base="xs:token"><xs:maxLength value="9"/></xs:restriction>
    </xs:simpleType>
  </xs:schema>`;

  it("leaves out @xsd* tags that the JSON Schema tags say", async () => {
    const { code } = generateTypes(await schemaSet(PREFER_XSD), { roundTrip: true });
    expect(code).toContain(`/**
 * @minLength 2
 * @pattern ^(?:[a-z]+)$
 * @xsdSimpleType p:Code
 */
export type Code = string;`);
    expect(code).toContain(`  /**
   * @xmlInteger
   * @asType integer
   * @minimum 1
   */
  readonly count: number;`);
    expect(code).toContain(`  /** @maxLength 8 */
  readonly sku: string;`);
    expect(code).not.toContain("SkuSimpleType");
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @default false
   */
  readonly rush?: boolean;`);
  });

  it("keeps the @xsd* tags that say more", async () => {
    const { code } = generateTypes(await schemaSet(PREFER_XSD), { roundTrip: true });
    // JSON Schema has no xs:decimal or xs:token, and writes 1.50 as 1.5.
    expect(code).toContain(`  /** @xsdAttributes type=xs:decimal */
  readonly ratio: number;`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @default 1.5
   * @xsdAttributes default=1.50
   */
  readonly scale?: number;`);
    expect(code).toContain(`/**
 * @maxLength 9
 * @xsdSimpleType p:Word
 * @xsdRestriction xs:token
 * @xsdFacets maxLength=9
 */
export type Word = string;`);
    expect(code).toContain(`  /**
   * @xmlAttribute
   * @xsdAttributes type=p:Code
   */
  readonly code?: Code;`);
  });

  it("writes the same schema back from fewer @xsd* tags", async () => {
    const original = await schemaSet(PREFER_XSD);
    const { code } = generateTypes(original, { roundTrip: true });
    const project = await createTestProject({ "model.ts": code });
    const { model } = project.withProgram(["model.ts"], (program) => extractModel(program));
    const result = generateXsd(model, { adapter: fastXmlParserAdapter });
    expect(result.diagnostics).toEqual([]);
    const xml = (result.documents[0]?.xml ?? "").replaceAll(/>\s+</g, "><");
    expect(xml).toContain(`<xs:element name="count" type="xs:positiveInteger"/>`);
    expect(xml).toContain(`<xs:element name="ratio" type="xs:decimal"/>`);
    expect(xml).toContain(
      `<xs:element name="sku"><xs:simpleType><xs:restriction base="xs:string"><xs:maxLength value="8"/></xs:restriction></xs:simpleType></xs:element>`,
    );
    expect(xml).toContain(`<xs:attribute name="rush" type="xs:boolean" default="false"/>`);
    expect(xml).toContain(`<xs:attribute name="scale" type="xs:double" default="1.50"/>`);
    expect(xml).toContain(
      `<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:minLength value="2"/><xs:pattern value="[a-z]+"/></xs:restriction></xs:simpleType>`,
    );
  });

  it("keeps every @xsd* tag with jsonSchema: false", async () => {
    const { code } = generateTypes(await schemaSet(PREFER_XSD), {
      roundTrip: true,
      jsonSchema: false,
    });
    expect(code).toContain(`  /**
   * @xmlInteger
   * @xsdAttributes type=xs:positiveInteger
   */
  readonly count: number;`);
    expect(code).toContain(`/**
 * @xsdSimpleType p:Code
 * @xsdRestriction xs:string
 * @xsdFacets minLength=2
 * @xsdFacets pattern="[a-z]+"
 */
export type Code = string;`);
  });
});

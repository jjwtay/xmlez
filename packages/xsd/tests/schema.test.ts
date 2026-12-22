import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { DOMParser } from "@xmldom/xmldom";
import type { XmlAdapter, XmlReadOptions, XmlWriteOptions } from "@xmlez/adapter";
import { createDomParserAdapter } from "@xmlez/adapter-domparser";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  XSD_NAMESPACE,
  buildSchema,
  findXsd11Features,
  parseSchema,
  type ComplexType,
  type NestedParticle,
  type Schema,
  type SchemaContent,
  type TypeDefParticle,
} from "@xmlez/xsd";

import { XSD11_SCHEMA, librarySchema } from "./fixtures.js";

const adapters = [
  ["fast-xml-parser", fastXmlParserAdapter],
  ["domparser", createDomParserAdapter({ DOMParser })],
] as const;

function withoutNamespaceDeclarations(schema: Schema): Omit<Schema, "otherAttributes"> {
  const { otherAttributes: _ignored, ...rest } = schema;
  return rest;
}

describe.each(adapters)("parseSchema with the %s adapter", (_name, adapter) => {
  it("reads an XSD 1.0 schema into typed objects in document order", () => {
    const schema = parseSchema(librarySchema("xs"), adapter);
    expect(schema).toMatchObject({
      kind: "schema",
      targetNamespace: "urn:example:library",
      elementFormDefault: "qualified",
      otherAttributes: { "xmlns:xs": XSD_NAMESPACE, "xmlns:lib": "urn:example:library" },
    });
    expect(schema.content.map((item) => item.kind)).toEqual([
      "annotation",
      "import",
      "element",
      "complexType",
      "complexType",
      "simpleType",
      "simpleType",
      "attributeGroup",
    ]);
    expect(schema.content[0]).toEqual({
      kind: "annotation",
      items: [
        {
          kind: "documentation",
          lang: "en",
          content: [{ "#text": "A " }, { b: [{ "#text": "library" }] }, { "#text": " catalogue." }],
        },
      ],
    });
    expect(schema.content[3]).toEqual({
      kind: "complexType",
      name: "Library",
      particle: {
        kind: "sequence",
        particles: [
          {
            kind: "element",
            name: "book",
            type: "lib:Book",
            minOccurs: 0,
            maxOccurs: "unbounded",
          },
        ],
      },
      attributes: [{ kind: "attribute", name: "name", type: "xs:string", use: "required" }],
    });
    expect(schema.content[4]).toMatchObject({
      particle: {
        particles: [
          { kind: "element", name: "title" },
          {
            kind: "choice",
            particles: [
              { kind: "element", name: "author", maxOccurs: "unbounded" },
              { kind: "element", name: "editor" },
            ],
          },
          { kind: "any", namespace: "##other", processContents: "lax", minOccurs: 0 },
        ],
      },
      attributes: [
        { kind: "attribute", name: "isbn" },
        { kind: "attributeGroup", ref: "lib:Audit" },
      ],
      anyAttribute: { kind: "anyAttribute", namespace: "##other" },
    });
    expect(schema.content[5]).toEqual({
      kind: "simpleType",
      name: "Isbn",
      derivation: {
        kind: "restriction",
        base: "xs:string",
        facets: [
          { kind: "pattern", value: "[0-9]{13}" },
          { kind: "length", value: 13 },
        ],
      },
    });
  });

  it.each(["xsd", ""] as const)("reads the same schema written with prefix '%s'", (prefix) => {
    const reference = parseSchema(librarySchema("xs"), adapter);
    const schema = parseSchema(librarySchema(prefix), adapter);
    // Apart from the namespace declarations, only references to built-in types differ, and the
    // <b> in the documentation: without a prefix for the schema namespace it is in that
    // namespace, and as raw content it carries the declaration.
    const normalized = (value: Schema): string =>
      JSON.stringify(withoutNamespaceDeclarations(value))
        .replaceAll(
          new RegExp(`"${prefix === "" ? "" : `${prefix}:`}(string|token|dateTime)"`, "g"),
          '"xs:$1"',
        )
        .replaceAll(`,":@":{"@_xmlns":"${XSD_NAMESPACE}"}`, "");
    expect(JSON.stringify(schema).includes(`"@_xmlns":"${XSD_NAMESPACE}"`)).toBe(prefix === "");
    expect(normalized(schema)).toBe(normalized(reference));
  });

  it("reads XSD 1.1 constructs", () => {
    const schema = parseSchema(XSD11_SCHEMA, adapter);
    expect(schema).toMatchObject({
      xpathDefaultNamespace: "##targetNamespace",
      defaultAttributes: "Common",
    });
    expect(schema.content).toMatchObject([
      {
        kind: "override",
        schemaLocation: "base.xsd",
        content: [{ kind: "simpleType", name: "Code" }],
      },
      {
        kind: "defaultOpenContent",
        mode: "suffix",
        appliesToEmpty: true,
        any: { kind: "any", processContents: "lax" },
      },
      {
        kind: "complexType",
        openContent: { kind: "openContent", mode: "interleave", any: { notNamespace: "##local" } },
        particle: {
          kind: "all",
          particles: [
            { kind: "element", name: "min" },
            { kind: "any", notQName: "##defined", minOccurs: 0 },
          ],
        },
        attributes: [{ kind: "attribute", name: "unit", inheritable: true }],
        asserts: [{ kind: "assert", test: "min le 10" }],
      },
      {
        kind: "element",
        alternatives: [
          { kind: "alternative", test: "@kind = 'text'", type: "xs:string" },
          { kind: "alternative", type: "xs:anyType" },
        ],
      },
      {
        kind: "simpleType",
        derivation: {
          facets: [
            { kind: "explicitTimezone", value: "required" },
            { kind: "assertion", test: "$value lt current-dateTime()" },
          ],
        },
      },
    ]);
  });

  it("round-trips through buildSchema", () => {
    for (const xml of [
      librarySchema("xs"),
      librarySchema("xsd"),
      librarySchema(""),
      XSD11_SCHEMA,
    ]) {
      const schema = parseSchema(xml, adapter);
      // buildSchema always writes the xs prefix, declaring it alongside the
      // original declarations, which QName values such as type="xsd:string" still need.
      expect(parseSchema(buildSchema(schema, adapter), adapter)).toEqual({
        ...schema,
        otherAttributes: { "xmlns:xs": XSD_NAMESPACE, ...schema.otherAttributes },
      });
    }
  });

  it("reads a boolean attribute with white space around it", () => {
    const schema = parseSchema(
      `<xs:schema xmlns:xs="${XSD_NAMESPACE}"><xs:complexType name="T" mixed=" true "/></xs:schema>`,
      adapter,
    );
    expect(schema.content).toMatchObject([{ kind: "complexType", name: "T", mixed: true }]);
  });

  it("takes read options", () => {
    const xml = `<xs:schema xmlns:xs="${XSD_NAMESPACE}"><xs:complexType name="T" mixed="TRUE"/></xs:schema>`;
    expect(() => parseSchema(xml, adapter)).toThrow(
      `/schema/complexType[0]/@mixed: expected a boolean, got "TRUE"`,
    );
    expect(parseSchema(xml, adapter, { booleans: "ignoreCase" }).content).toMatchObject([
      { kind: "complexType", name: "T", mixed: true },
    ]);
  });

  it("reads a schema in another namespace through an alias", () => {
    const old = "http://www.w3.org/2000/10/XMLSchema";
    const xml = `<xsd:schema xmlns:xsd="${old}"><xsd:element name="a" type="xsd:string"/></xsd:schema>`;
    expect(() => parseSchema(xml, adapter)).toThrow("expected root");
    expect(
      parseSchema(xml, adapter, { namespaceAliases: { [old]: XSD_NAMESPACE } }).content,
    ).toMatchObject([{ kind: "element", name: "a", type: "xsd:string" }]);
  });

  it("leaves an empty number or boolean attribute out with emptyScalars", () => {
    const xml = `<xs:schema xmlns:xs="${XSD_NAMESPACE}"><xs:element name="a" minOccurs="" nillable=" "/></xs:schema>`;
    expect(() => parseSchema(xml, adapter)).toThrow(
      `/schema/element[0]/@minOccurs: expected a number, got ""`,
    );
    const [element] = parseSchema(xml, adapter, { emptyScalars: "absent" }).content;
    expect(element).toEqual({ kind: "element", name: "a" });
  });

  it("rejects documents that are not schemas", () => {
    expect(() => parseSchema("<schema/>", adapter)).toThrow(
      `expected root <{${XSD_NAMESPACE}}schema>, got <schema>`,
    );
    expect(() => parseSchema(`<xs:element xmlns:xs="${XSD_NAMESPACE}"/>`, adapter)).toThrow(
      "expected root",
    );
  });
});

describe("buildSchema", () => {
  it("writes the xs prefix, declares the namespace and keeps other declarations", () => {
    const xml = buildSchema(
      {
        kind: "schema",
        targetNamespace: "urn:t",
        otherAttributes: { "xmlns:t": "urn:t" },
        content: [
          { kind: "element", name: "a", type: "t:A" },
          {
            kind: "complexType",
            name: "A",
            particle: { kind: "sequence", particles: [{ kind: "any", maxOccurs: "unbounded" }] },
            attributes: [],
            asserts: [],
          },
        ],
      },
      fastXmlParserAdapter,
    );
    expect(xml).toBe(
      `<xs:schema xmlns:xs="${XSD_NAMESPACE}" targetNamespace="urn:t" xmlns:t="urn:t">` +
        `<xs:element name="a" type="t:A"/>` +
        `<xs:complexType name="A"><xs:sequence><xs:any maxOccurs="unbounded"/></xs:sequence></xs:complexType>` +
        `</xs:schema>`,
    );
  });
});

describe("findXsd11Features", () => {
  it("finds nothing in an XSD 1.0 schema", () => {
    expect(findXsd11Features(parseSchema(librarySchema("xs"), fastXmlParserAdapter))).toEqual([]);
  });

  it("lists XSD 1.1 constructs with their paths", () => {
    expect(findXsd11Features(parseSchema(XSD11_SCHEMA, fastXmlParserAdapter))).toEqual([
      { path: "/schema/@xpathDefaultNamespace", feature: "xpathDefaultNamespace attribute" },
      { path: "/schema/@defaultAttributes", feature: "defaultAttributes attribute" },
      { path: "/schema/override[0]", feature: "override element" },
      { path: "/schema/defaultOpenContent[1]", feature: "defaultOpenContent element" },
      { path: "/schema/complexType[2]/openContent", feature: "openContent element" },
      {
        path: "/schema/complexType[2]/openContent/any/@notNamespace",
        feature: "notNamespace attribute",
      },
      { path: "/schema/complexType[2]/all/any[1]", feature: "any inside all" },
      { path: "/schema/complexType[2]/all/any[1]/@notQName", feature: "notQName attribute" },
      {
        path: "/schema/complexType[2]/attribute[0]/@inheritable",
        feature: "inheritable attribute",
      },
      { path: "/schema/complexType[2]/assert[0]", feature: "assert element" },
      { path: "/schema/element[3]/alternative[0]", feature: "alternative element" },
      { path: "/schema/element[3]/alternative[1]", feature: "alternative element" },
      {
        path: "/schema/simpleType[4]/restriction/explicitTimezone[0]",
        feature: "explicitTimezone element",
      },
      { path: "/schema/simpleType[4]/restriction/assertion[1]", feature: "assertion element" },
    ]);
  });
});

describe("generated parser", () => {
  it("is up to date with the model", async () => {
    const model = fileURLToPath(new URL("../src/model.ts", import.meta.url));
    const outFile = fileURLToPath(new URL("../src/generated/schema.xml.ts", import.meta.url));
    const result = generate({ files: [model], outFile });
    expect(result.diagnostics).toEqual([]);
    expect(await readFile(outFile, "utf8")).toBe(result.code);
  });
});

describe("buildSchema with prefixes", () => {
  it("writes a schema in the default namespace", () => {
    const schema = parseSchema(
      `<xs:schema xmlns:xs="${XSD_NAMESPACE}"><xs:element name="a" type="xs:string"/></xs:schema>`,
      fastXmlParserAdapter,
    );
    const xml = buildSchema(schema, fastXmlParserAdapter, { prefixes: { [XSD_NAMESPACE]: "" } });
    // The type is a QName in text, so the declaration of xs stays.
    expect(xml).toBe(
      `<schema xmlns="${XSD_NAMESPACE}" xmlns:xs="${XSD_NAMESPACE}"><element name="a" type="xs:string"/></schema>`,
    );
    expect(parseSchema(xml, fastXmlParserAdapter).content).toEqual(schema.content);
  });
});

describe("types", () => {
  it("types the public API", () => {
    expectTypeOf(parseSchema).returns.toEqualTypeOf<Schema>();
    expectTypeOf(parseSchema).parameter(1).toEqualTypeOf<XmlAdapter>();
    expectTypeOf(parseSchema).parameter(2).toEqualTypeOf<XmlReadOptions | undefined>();
    expectTypeOf(parseSchema).toBeCallableWith("", fastXmlParserAdapter);
    expectTypeOf(buildSchema).parameter(2).toEqualTypeOf<XmlWriteOptions | undefined>();
    expectTypeOf<Schema["content"]>().toEqualTypeOf<readonly SchemaContent[]>();
    expectTypeOf<NestedParticle["kind"]>().toEqualTypeOf<
      "element" | "group" | "choice" | "sequence" | "any"
    >();
    expectTypeOf<ComplexType["particle"]>().toEqualTypeOf<TypeDefParticle | undefined>();
    expectTypeOf<TypeDefParticle["kind"]>().toEqualTypeOf<
      "group" | "all" | "choice" | "sequence"
    >();
  });
});

describe("README example", () => {
  it("reads an anonymous complex type and finds the 1.1 assert", () => {
    const schema = parseSchema(
      `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
         <xs:element name="note">
           <xs:complexType>
             <xs:sequence>
               <xs:element name="to" type="xs:string" maxOccurs="unbounded"/>
               <xs:element name="body" type="xs:string"/>
             </xs:sequence>
             <xs:assert test="count(to) le 10"/>
           </xs:complexType>
         </xs:element>
       </xs:schema>`,
      fastXmlParserAdapter,
    );
    expect(schema.content[0]).toMatchObject({
      kind: "element",
      typeDefinition: {
        kind: "complexType",
        particle: {
          kind: "sequence",
          particles: [{ kind: "element", name: "to", maxOccurs: "unbounded" }, { name: "body" }],
        },
      },
    });
    expect(findXsd11Features(schema)).toEqual([
      { path: "/schema/element[0]/complexType/assert[0]", feature: "assert element" },
    ]);
  });
});

/**
 * With `roundTrip`, a restriction in `simpleContent` and a prohibited attribute are written back.
 * Each written schema is compiled with libxml2, and has to accept what its original accepts.
 */

import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel } from "@xmlez/xml-docs";
import { generateXsd, loadSchemaSet, type SchemaSet } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";
import { validateXML } from "xmllint-wasm";

import { generateTypes, type CodegenOptions } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

const STYLES = ["interface", "type", "class"] as const;

function load(main: string, files: ReadonlyMap<string, string>): Promise<SchemaSet> {
  return loadSchemaSet(main, {
    adapter: fastXmlParserAdapter,
    load: (location) => {
      const xsd = files.get(location);
      if (xsd === undefined) {
        throw new Error(`no ${location}`);
      }
      return xsd;
    },
  });
}

interface RoundTrip {
  readonly code: string;
  readonly original: SchemaSet;
  readonly written: SchemaSet;
  readonly files: ReadonlyMap<string, string>;
}

/** Writes schemas as TypeScript, and that as schemas again. The first one is loaded. */
async function roundTrip(
  files: ReadonlyMap<string, string>,
  options: CodegenOptions = {},
): Promise<RoundTrip> {
  const [main = ""] = files.keys();
  const original = await load(main, files);
  expect(original.diagnostics).toEqual([]);
  const { code, diagnostics } = generateTypes(original, { ...options, roundTrip: true });
  expect(diagnostics).toEqual([]);
  const project = await createTestProject({ "model.ts": code });
  expect(project.typeErrors(["model.ts"])).toEqual([]);
  const extracted = project.withProgram(["model.ts"], (program) => extractModel(program));
  expect(extracted.diagnostics).toEqual([]);
  const result = generateXsd(extracted.model, { adapter: fastXmlParserAdapter });
  expect(result.diagnostics).toEqual([]);
  const written = new Map(result.documents.map(({ location, xml }) => [location, xml]));
  return { code, original, written: await load(main, written), files: written };
}

/** Which of the documents libxml2 accepts. Fails when it cannot compile the schema. */
async function accepted(xsd: string, documents: readonly string[]): Promise<readonly string[]> {
  const { rawOutput } = await validateXML({
    schema: { fileName: "schema.xsd", contents: xsd },
    xml: documents.map((contents, index) => ({ fileName: `${index}.xml`, contents })),
  });
  const verdicts = documents.map(
    (_, index) =>
      new RegExp(`^${index}\\.xml (validates|fails to validate)$`, "m").exec(rawOutput)?.[1],
  );
  expect(verdicts, rawOutput).not.toContain(undefined);
  return documents.filter((_, index) => verdicts[index] === "validates");
}

const schemaOf = (body: string): string =>
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:t" targetNamespace="urn:t" elementFormDefault="qualified">${body}</xs:schema>`;

const CODE = `
  <xs:complexType name="Code"><xs:simpleContent><xs:extension base="xs:string">
    <xs:attribute name="space" type="xs:string"/><xs:attribute name="lang" type="xs:string"/>
  </xs:extension></xs:simpleContent></xs:complexType>`;

const restriction = (name: string, base: string, body: string): string =>
  `<xs:complexType name="${name}"><xs:simpleContent><xs:restriction base="t:${base}">${body}</xs:restriction></xs:simpleContent></xs:complexType>`;

const element = (type: string): string => `<xs:element name="r" type="t:${type}"/>`;

const MIXED = `
  <xs:complexType name="M" mixed="true">
    <xs:sequence><xs:element name="b" type="xs:string" minOccurs="0"/></xs:sequence>
    <xs:attribute name="m" type="xs:string"/>
  </xs:complexType>
  ${restriction("T", "M", '<xs:simpleType><xs:restriction base="xs:string"><xs:maxLength value="3"/></xs:restriction></xs:simpleType>')}`;

interface Case {
  readonly name: string;
  readonly schema: string;
  /** What has to be in the types. */
  readonly tags: readonly string[];
  /** Attributes and content of the root element `r`. */
  readonly valid: readonly string[];
  readonly invalid: readonly string[];
  /** The written schema also lists the attributes that are inherited, which means the same. */
  readonly listsInherited?: boolean;
}

const CASES: readonly Case[] = [
  {
    name: "a facet, a redeclared attribute and a prohibited one",
    schema: `${CODE}${restriction(
      "Short",
      "Code",
      `<xs:maxLength value="5"/>
       <xs:attribute name="space" type="xs:string" use="required"/>
       <xs:attribute name="lang" use="prohibited"/>`,
    )}${element("Short")}`,
    tags: ["@xsdRestriction t:Code", "@xsdFacets maxLength=5", "@xsdProhibited name=lang"],
    valid: [' space="s">abc'],
    invalid: [' space="s">abcdef', ">abc", ' space="s" lang="en">abc'],
  },
  {
    name: "nothing but the base",
    schema: `${CODE}${restriction("Same", "Code", "")}${element("Same")}`,
    tags: ["@xsdRestriction t:Code"],
    valid: [">abc", ' space="s" lang="en">abc'],
    invalid: [' other="o">abc'],
  },
  {
    name: "an attribute declared again without a change",
    schema: `${CODE}${restriction(
      "Again",
      "Code",
      '<xs:attribute name="space" type="xs:string"/>',
    )}${element("Again")}`,
    tags: ["@xsdRestriction t:Code"],
    valid: [">abc", ' space="s" lang="en">abc'],
    invalid: [' other="o">abc'],
  },
  {
    name: "an enumeration with characters that a comment cannot have",
    schema: `${CODE}${restriction(
      "Listed",
      "Code",
      `<xs:enumeration value="a b"/><xs:enumeration value="c*/d"/><xs:enumeration value="@e"/>
       <xs:enumeration value=""/><xs:enumeration value="1&#10;2"/><xs:enumeration value="&quot;q&quot;"/>`,
    )}${element("Listed")}`,
    tags: ['@xsdFacets enumeration="a b"', '@xsdFacets enumeration=""'],
    valid: [">a b", ">c*/d", ">@e", ">", ">1\n2", ' lang="en">"q"'],
    invalid: [">a", ">c", ">1 2"],
  },
  {
    name: "an inline simple type with facets of its own",
    schema: `${CODE}${restriction(
      "Inline",
      "Code",
      `<xs:simpleType><xs:restriction base="xs:string"><xs:pattern value="[a-z]+"/><xs:pattern value="[0-9]+"/></xs:restriction></xs:simpleType>
       <xs:minLength value="2"/><xs:whiteSpace value="collapse"/>`,
    )}${element("Inline")}`,
    tags: [
      "@xsdAttributes simpleType=",
      "@xsdFacets minLength=2",
      "@xsdFacets whiteSpace=collapse",
    ],
    valid: [">abc", ">123"],
    invalid: [">a", ">a1"],
  },
  {
    name: "a restriction of a restriction, and an extension of that",
    schema: `${CODE}${restriction("One", "Code", '<xs:attribute name="lang" use="prohibited"/>')}
      ${restriction("Two", "One", '<xs:pattern value="a.*"/><xs:pattern value="b.*"/>')}
      <xs:complexType name="Three"><xs:simpleContent><xs:extension base="t:Two">
        <xs:attribute name="more" type="xs:int"/>
      </xs:extension></xs:simpleContent></xs:complexType>${element("Three")}`,
    tags: ["@xsdRestriction t:Code", "@xsdRestriction t:One", "@xsdFacets pattern=b.*"],
    valid: [' more="1">a1', ' space="s">b1'],
    invalid: [">c1", ' lang="en">a1', ' more="x">a1'],
  },
  {
    name: "a prohibited attribute that an extension declares again",
    schema: `${CODE}${restriction("Short", "Code", '<xs:attribute name="lang" use="prohibited"/>')}
      <xs:complexType name="Again"><xs:simpleContent><xs:extension base="t:Short">
        <xs:attribute name="lang" type="xs:string"/>
      </xs:extension></xs:simpleContent></xs:complexType>${element("Again")}`,
    tags: ["@xsdProhibited name=lang"],
    valid: [' lang="en">abc'],
    invalid: [' other="o">abc'],
  },
  {
    name: "prohibited attributes that are qualified, or references",
    schema: `<xs:attribute name="g" type="xs:string"/>
      <xs:complexType name="Base"><xs:simpleContent><xs:extension base="xs:string">
        <xs:attribute ref="t:g"/><xs:attribute name="q" type="xs:string" form="qualified"/>
        <xs:attribute name="u" type="xs:string"/>
      </xs:extension></xs:simpleContent></xs:complexType>
      ${restriction("Less", "Base", '<xs:attribute ref="t:g" use="prohibited"/><xs:attribute name="q" form="qualified" use="prohibited"/>')}
      ${element("Less")}`,
    tags: ["@xsdProhibited ref=t:g", "@xsdProhibited name=q form=qualified"],
    valid: [">abc", ' u="u">abc'],
    invalid: [' t:g="g">abc', ' t:q="q">abc'],
  },
  {
    name: "a prohibited attribute in complex content",
    schema: `<xs:complexType name="Base"><xs:sequence><xs:element name="e" type="xs:string"/></xs:sequence>
        <xs:attribute name="a" type="xs:string"/><xs:attribute name="b" type="xs:string"/></xs:complexType>
      <xs:complexType name="Less"><xs:complexContent><xs:restriction base="t:Base">
        <xs:sequence><xs:element name="e" type="xs:string"/></xs:sequence>
        <xs:attribute name="a" use="prohibited"/>
      </xs:restriction></xs:complexContent></xs:complexType>${element("Less")}`,
    tags: ["@xsdProhibited name=a"],
    valid: ["><t:e>x</t:e>", ' b="b"><t:e>x</t:e>'],
    invalid: [' a="a"><t:e>x</t:e>'],
    listsInherited: true,
  },
  {
    name: "a wildcard that is left out",
    schema: `<xs:complexType name="Open"><xs:simpleContent><xs:extension base="xs:string">
        <xs:anyAttribute namespace="##other" processContents="lax"/></xs:extension></xs:simpleContent></xs:complexType>
      ${restriction("Closed", "Open", "")}${element("Closed")}`,
    tags: ["@xsdRestriction t:Open"],
    valid: [">abc"],
    invalid: [' xmlns:o="urn:o" o:a="1">abc'],
  },
  {
    name: "a wildcard that is declared again",
    schema: `<xs:complexType name="Open"><xs:simpleContent><xs:extension base="xs:string">
        <xs:anyAttribute namespace="##other" processContents="lax"/></xs:extension></xs:simpleContent></xs:complexType>
      ${restriction("Still", "Open", '<xs:anyAttribute namespace="##other" processContents="lax"/>')}${element("Still")}`,
    tags: ["@xsdRestriction t:Open"],
    valid: [">abc", ' xmlns:o="urn:o" o:a="1">abc'],
    invalid: [' a="1">abc'],
  },
  {
    name: "a base with mixed content",
    schema: `${MIXED}${element("T")}`,
    tags: ["@xsdRestriction t:M", "@xsdAttributes simpleType="],
    valid: [">abc", ' m="m">abc'],
    invalid: [">abcd", "><t:b>x</t:b>"],
  },
  {
    name: "a restriction of a type whose base has mixed content",
    schema: `${MIXED}${restriction("U", "T", '<xs:minLength value="2"/><xs:attribute name="m" type="xs:string" use="required"/>')}${element("U")}`,
    tags: ["@xsdRestriction t:T", "@xsdFacets minLength=2"],
    valid: [' m="m">abc'],
    invalid: [' m="m">a', ' m="m">abcd', ">abc", ' m="m"><t:b>x</t:b>'],
  },
  {
    name: "an extension of a type whose base has mixed content",
    schema: `${MIXED}<xs:complexType name="V"><xs:simpleContent><xs:extension base="t:T">
        <xs:attribute name="v" type="xs:string"/></xs:extension></xs:simpleContent></xs:complexType>${element("V")}`,
    tags: ["@xsdRestriction t:M"],
    valid: [' m="m" v="v">abc'],
    invalid: [">abcd", "><t:b>x</t:b>"],
  },
  {
    name: "the anonymous type of an element",
    schema: `${CODE}<xs:element name="r"><xs:complexType><xs:simpleContent><xs:restriction base="t:Code">
        <xs:length value="3"/><xs:attribute name="lang" use="prohibited"/>
      </xs:restriction></xs:simpleContent></xs:complexType></xs:element>`,
    tags: ["@xsdFacets length=3", "@xsdProhibited name=lang"],
    valid: [">abc", ' space="s">abc'],
    invalid: [">ab", ' lang="en">abc'],
  },
];

const documentOf = (text: string): string => `<t:r xmlns:t="urn:t"${text}</t:r>`;

describe.each(STYLES)("a schema written back from %s declarations", (style) => {
  it.each(CASES)("has $name", async ({ schema, tags, valid, invalid, listsInherited }) => {
    const xsd = schemaOf(schema);
    const { code, original, written, files } = await roundTrip(new Map([["t.xsd", xsd]]), {
      style,
    });
    for (const tag of tags) {
      expect(code).toContain(tag);
    }
    if (listsInherited !== true) {
      expect(components(written)).toEqual(components(original));
    }

    const documents = [...valid, ...invalid].map(documentOf);
    expect(await accepted(xsd, documents)).toEqual(valid.map(documentOf));
    expect(await accepted(files.get("t.xsd") ?? "", documents)).toEqual(valid.map(documentOf));
  });
});

it("writes back a prohibited xml:lang", async () => {
  const xml = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://www.w3.org/XML/1998/namespace"><xs:attribute name="lang" type="xs:language"/></xs:schema>`;
  const main =
    schemaOf(`<xs:import namespace="http://www.w3.org/XML/1998/namespace" schemaLocation="xml.xsd"/>
    <xs:complexType name="Base"><xs:simpleContent><xs:extension base="xs:string"><xs:attribute ref="xml:lang"/></xs:extension></xs:simpleContent></xs:complexType>
    ${restriction("Less", "Base", '<xs:attribute ref="xml:lang" use="prohibited"/>')}${element("Less")}`);
  const { code, original, written } = await roundTrip(
    new Map([
      ["t.xsd", main],
      ["xml.xsd", xml],
    ]),
  );
  expect(code).toContain("@xsdProhibited ref=xml:lang");
  expect(components(written)).toEqual(components(original));
});

it("writes back the unqualified datatypes of UBL 2.1", async () => {
  const names = ["UBL-UnqualifiedDataTypes-2.1.xsd", "CCTS_CCT_SchemaModule-2.1.xsd"];
  const files = new Map<string, string>();
  for (const name of names) {
    const url = new URL(`fixtures/schemas/ubl/common/${name}`, import.meta.url);
    files.set(name, await readFile(url, "utf8"));
  }
  const { original, written } = await roundTrip(files);
  expect(components(written)).toEqual(components(original));
});

it("writes none of these tags without roundTrip", async () => {
  const [first] = CASES;
  const set = await load("t.xsd", new Map([["t.xsd", schemaOf(first?.schema ?? "")]]));
  expect(generateTypes(set).code).not.toMatch(/@xsd/);
});

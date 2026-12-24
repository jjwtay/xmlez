/** The property for the text of a mixed type without elements, and of the types that extend it. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles, loadSchemaSet } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject } from "./helpers.js";

const schemaOf = (content: string): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${content}</xs:schema>`;

const ANY =
  '<xs:sequence><xs:any processContents="lax" minOccurs="0" maxOccurs="unbounded"/></xs:sequence>';
const ELEMENT = '<xs:sequence><xs:element name="b" type="xs:string"/></xs:sequence>';
const ID = '<xs:attribute name="id"/>';
const VALUE = '<xs:attribute name="value"/>';
const EMPTY = "<xs:sequence/>";

const mixed = (content: string, attributes = ""): string =>
  `<xs:complexType mixed="true"${attributes}>${content}</xs:complexType>`;

const type = (name: string, content: string, attributes = ""): string =>
  mixed(content, ` name="${name}"${attributes}`);

const extending = (base: string, content: string): string =>
  `<xs:complexContent><xs:extension base="${base}">${content}</xs:extension></xs:complexContent>`;

const root = (name: string, content: string): string =>
  `<xs:element name="${name}">${mixed(content)}</xs:element>`;

const ABSTRACT = ' abstract="true"';

/** The name of a document's root in the names of functions. */
const nameOf = (xml: string): string => (/^<(\w)/.exec(xml)?.[1] ?? "").toUpperCase();

/** Reads documents with the parser for a schema; it has to be free of errors. */
async function readerOf(content: string) {
  const { code, diagnostics } = await generateTypesFromXsd("main.xsd", {
    adapter,
    load: () => schemaOf(content),
  });
  const project = await createTestProject({ "model.ts": code });
  const parser = generate({
    files: [project.file("model.ts")],
    outFile: project.file("model.xml.ts"),
    compilerOptions: STRICT_OPTIONS,
  });
  expect(parser.diagnostics).toEqual([]);
  await project.write("model.xml.ts", parser.code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  const read = (xml: string): unknown => module.fn(`parse${nameOf(xml)}`)(xml, adapter);
  return {
    code,
    warnings: diagnostics.map(({ message }) => message),
    read,
    written: (xml: string): unknown => module.fn(`build${nameOf(xml)}`)(read(xml), adapter),
  };
}

const MIXED_EXTENSION =
  "mixed content in an extension is not supported; text between child elements is not modelled";
const notModelled = (name: string): string =>
  `complexType "${name}": its text is not modelled, since a type that extends it has content of its own`;

const warningsFor = async (content: string) =>
  (await readerOf(content)).warnings.filter((message) => !message.endsWith(MIXED_EXTENSION));

describe("a mixed type that extends a mixed type, and adds only attributes", () => {
  it("reads its text by the content of the base type", async () => {
    const { read, written, warnings } = await readerOf(
      type(
        "Inline",
        '<xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element name="b" type="xs:string"/></xs:choice>',
      ) + root("p", extending("Inline", ID)),
    );
    expect(warnings).toEqual([]);
    expect(read('<p id="1">x<b>2</b>z</p>')).toEqual({
      kind: "p",
      id: "1",
      content: ["x", { kind: "b", value: "2" }, "z"],
    });
    expect(written('<p id="1">x<b>2</b>z</p>')).toBe('<p id="1">x<b>2</b>z</p>');
  });

  it.each([
    ["without a particle", ""],
    ["with an empty particle", EMPTY],
  ])("reads its text by the text of the base type, %s", async (_name, content) => {
    const { code, read, written } = await readerOf(
      type("Inline", content) +
        type("Middle", extending("Inline", ID)) +
        root("p", extending("Inline", ID)) +
        root("q", extending("Middle", '<xs:attribute name="lang"/>')),
    );
    expect(code.match(/@xmlText/g)).toHaveLength(1);
    expect(read('<p id="1">x</p>')).toEqual({ kind: "p", id: "1", value: "x" });
    expect(read('<q id="1" lang="en">x</q>')).toEqual({
      kind: "q",
      id: "1",
      lang: "en",
      value: "x",
    });
    expect(written('<q id="1" lang="en">x</q>')).toBe('<q id="1" lang="en">x</q>');
  });

  it("keeps the place of the text in an inherited xs:any", async () => {
    const { code, written } = await readerOf(
      type("Inline", ANY) + root("p", extending("Inline", ID)),
    );
    expect(code).not.toContain("@xmlText");
    expect(written('<p id="1">x<y/>z</p>')).toBe('<p id="1">x<y/>z</p>');
  });

  it("has its text when the base type is not mixed", async () => {
    const { read } = await readerOf(
      `<xs:complexType name="Base">${ID}</xs:complexType>${root("p", extending("Base", ""))}`,
    );
    expect(read('<p id="1">x</p>')).toEqual({ kind: "p", id: "1", value: "x" });
  });
});

describe("text beside an attribute named value", () => {
  const EXPECTED = { kind: "o", value: "1", valueText: "x" };
  it.each([
    ["mixed content", root("o", VALUE)],
    ["mixed content with an empty particle", root("o", EMPTY + VALUE)],
    [
      "simple content",
      `<xs:element name="o"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">${VALUE}</xs:extension></xs:simpleContent></xs:complexType></xs:element>`,
    ],
  ])("is valueText, in %s", async (_name, content) => {
    const { read, written } = await readerOf(content);
    expect(read('<o value="1">x</o>')).toEqual(EXPECTED);
    expect(written('<o value="1">x</o>')).toBe('<o value="1">x</o>');
  });
});

describe("a mixed type whose particle has no elements", () => {
  it("has its text, and so has an element that extends it", async () => {
    const { read, warnings } = await readerOf(
      type("Inline", EMPTY) +
        '<xs:element name="q" type="Inline"/>' +
        root("p", extending("Inline", ID)),
    );
    expect(warnings).toEqual([]);
    expect(read("<q>x</q>")).toEqual({ kind: "q", value: "x" });
    expect(read('<p id="1">x</p>')).toEqual({ kind: "p", id: "1", value: "x" });
  });

  it("has its text when the particle is a group without elements", async () => {
    const { read } = await readerOf(
      `<xs:group name="Nothing"><xs:sequence/></xs:group>${root("q", '<xs:group ref="Nothing"/>')}`,
    );
    expect(read("<q>x</q>")).toEqual({ kind: "q", value: "x" });
  });

  it.each([
    ["attribute", ELEMENT + VALUE, '<r value="1">x<b>2</b></r>', { b: "2" }],
    [
      "element",
      '<xs:sequence><xs:element name="value" type="xs:string"/></xs:sequence>',
      "<r>x<value>1</value></r>",
      {},
    ],
  ])("leaves the name value to an %s of an extension", async (_name, own, xml, others) => {
    for (const extension of [
      type("R", extending("Inline", own)) + '<xs:element name="r" type="R"/>',
      root("r", extending("Inline", own)),
      type("Middle", extending("Inline", ID)) + root("r", extending("Middle", own)),
    ]) {
      const { read, written } = await readerOf(
        `${type("Inline", EMPTY)}<xs:element name="q" type="Inline"/>${extension}`,
      );
      expect(read(xml)).toEqual({ kind: "r", value: "1", valueText: "x", ...others });
      expect(written(xml)).toBe(xml);
      expect(read("<q>x</q>")).toEqual({ kind: "q", valueText: "x" });
    }
  });

  // The remark of kml-ts: an element that has the other name too keeps it.
  it("takes a name that no extension has", async () => {
    const { read, written } = await readerOf(
      type("Inline", EMPTY) +
        root(
          "r",
          extending(
            "Inline",
            `<xs:sequence><xs:element name="valueText" type="xs:string"/></xs:sequence>${VALUE}`,
          ),
        ),
    );
    const xml = '<r value="1">x<valueText>2</valueText></r>';
    expect(read(xml)).toEqual({ kind: "r", value: "1", valueText: "2", valueText2: "x" });
    expect(written(xml)).toBe(xml);
  });

  it("keeps the name value for a base type without a particle", async () => {
    const { read } = await readerOf(
      type("Inline", "") + root("r", extending("Inline", ELEMENT + VALUE)),
    );
    expect(read('<r value="1">x<b>2</b></r>')).toEqual({
      kind: "r",
      value: "x",
      valueAttribute: "1",
      b: "2",
    });
  });
});

/** The table of the issue: what is written back for the extensions of a base type. */
describe("a base type that is extended with content", () => {
  const G = { name: "g", own: ANY, xml: "<g>x<y/>z</g>" };
  const H = { name: "h", own: ELEMENT, xml: "<h>x<b>1</b>z</h>" };
  const LOST = "<h><b>1</b></h>";
  const MOVED = "<h>xz<b>1</b></h>";
  /** With elements only, but it inherits the xs:any of `G`. */
  const E = { name: "e", own: ELEMENT.replaceAll('"b"', '"c"').replace("/>", ' minOccurs="0"/>') };

  const schema = (base: string, attributes: string, kinds: string, isNamed: boolean): string => {
    const named = (name: string, content: string): string =>
      isNamed
        ? `${type(name.toUpperCase(), content)}<xs:element name="${name}" type="${name.toUpperCase()}"/>`
        : root(name, content);
    return [
      type("Base", base, attributes),
      kinds.includes("g") ? named(G.name, extending("Base", G.own)) : "",
      kinds.includes("h") ? named(H.name, extending("Base", H.own)) : "",
      kinds.includes("e")
        ? type("N", extending("Base", ANY)) + named(E.name, extending("N", E.own))
        : "",
    ].join("");
  };

  const PARTICLE = [
    ["g", G.xml, G.xml],
    ["h", H.xml, MOVED],
    ["gh", H.xml, LOST],
    ["gh", G.xml, G.xml],
    ["e", "<e>x<y/>z</e>", "<e>x<y/>z</e>"],
  ] as const;

  const rows = [
    ...PARTICLE.map((row) => ["with a particle", EMPTY, "", ...row] as const),
    ...PARTICLE.map((row) => ["abstract, with a particle", EMPTY, ABSTRACT, ...row] as const),
    ...(
      [
        ["g", G.xml, G.xml],
        ["gh", G.xml, "<g>xz<y/></g>"],
        ["gh", H.xml, MOVED],
        ["e", "<e>x<y/>z</e>", "<e>x<y/>z</e>"],
        ["h", H.xml, MOVED],
      ] as const
    ).map((row) => ["abstract, without a particle", "", ABSTRACT, ...row] as const),
    ...(
      [
        ["g", G.xml, "<g>xz<y/></g>"],
        ["e", "<e>x<y/>z</e>", "<e>xz<y/></e>"],
        ["h", H.xml, MOVED],
      ] as const
    ).map((row) => ["without a particle", "", "", ...row] as const),
  ];

  it.each(
    rows.map(
      (row) => [`${row[0]}, extended by ${row[3]}: ${row[4]} gives ${row[5]}`, row] as const,
    ),
  )("%s", async (_name, [, base, attributes, kinds, xml, expected]) => {
    for (const isNamed of [true, false]) {
      const { written } = await readerOf(schema(base, attributes, kinds, isNamed));
      expect(written(xml)).toBe(expected);
    }
  });

  it("gives a warning when its text is not read, and it is not abstract", async () => {
    expect(await warningsFor(schema(EMPTY, "", "g", true))).toEqual([notModelled("Base")]);
    expect(await warningsFor(schema(EMPTY, "", "h", true))).toEqual([]);
    expect(await warningsFor(schema(EMPTY, ABSTRACT, "g", true))).toEqual([]);
    expect(await warningsFor(schema("", ABSTRACT, "g", true))).toEqual([]);
    expect(await warningsFor(schema("", "", "g", true))).toEqual([]);
  });

  it.each([
    ["with a particle", EMPTY],
    ["without a particle", ""],
  ])("leaves the text to extensions when it is abstract, %s", async (_name, base) => {
    const { read, written } = await readerOf(
      type("Base", base, ABSTRACT) +
        type("Middle", extending("Base", ID), ABSTRACT) +
        root("g", extending("Middle", ANY)) +
        root("a", extending("Base", ID)),
    );
    expect(written('<g id="1">x<y/>z</g>')).toBe('<g id="1">x<y/>z</g>');
    expect(read('<a id="1">x</a>')).toEqual({ kind: "a", id: "1", value: "x" });
  });

  it("still reads its own text when it is concrete and has no particle", async () => {
    const { read } = await readerOf(
      `${type("Base", "")}<xs:element name="q" type="Base"/>${root("g", extending("Base", ANY))}`,
    );
    expect(read("<q>x</q>")).toEqual({ kind: "q", value: "x" });
  });
});

/** What is compared of the types of a schema. */
const modelsOf = async (text: string) => {
  const { types } = await loadSchemaSet("main.xsd", { adapter, load: () => text });
  return [...types.values()].map(({ key, node }) => ({
    key,
    isMixed: node.kind === "complexType" && node.mixed,
    isAbstract: node.kind === "complexType" && node.abstract === true,
    text: JSON.stringify(node).match(/"kind":"(?:sequence|any|element|attribute)"/g),
  }));
};

it("is written back to the same content models with roundTrip", async () => {
  const xsd = schemaOf(
    type("Inline", EMPTY) +
      type("R", extending("Inline", ELEMENT + VALUE)) +
      type("Base", "", ABSTRACT) +
      type("G", extending("Base", ANY)),
  );
  const { code } = await generateTypesFromXsd("main.xsd", {
    adapter,
    load: () => xsd,
    roundTrip: true,
  });
  const project = await createTestProject({ "model.ts": code });
  const { documents, diagnostics } = generateXsdFromFiles({
    files: [project.file("model.ts")],
    adapter,
    compilerOptions: STRICT_OPTIONS,
  });
  expect(diagnostics).toEqual([]);
  expect(await modelsOf(documents[0]?.xml ?? "")).toEqual(await modelsOf(xsd));
});

/** The `nilAttributes` option: what nil elements keep of their attributes. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel, generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsd, loadSchemaSet } from "@xmlez/xsd";
import { describe, expect, expectTypeOf, it } from "vitest";

import { generateTypesFromXsd, type CodegenOptions, type CodegenStyle } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

const STYLES: readonly CodegenStyle[] = ["interface", "type", "class"];
const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const BASE = `
<xs:complexType name="Depth"><xs:simpleContent><xs:extension base="xs:int">
  <xs:attribute name="uom" type="xs:string"/><xs:attribute name="id" type="xs:string" use="required"/>
</xs:extension></xs:simpleContent></xs:complexType>
<xs:complexType name="Deeper"><xs:simpleContent><xs:extension base="Depth">
  <xs:attribute name="nilReason" type="xs:string"/>
</xs:extension></xs:simpleContent></xs:complexType>
<xs:complexType name="Open"><xs:sequence><xs:element name="p" type="xs:string"/></xs:sequence>
  <xs:anyAttribute processContents="lax"/></xs:complexType>
<xs:complexType name="Plain"><xs:sequence><xs:element name="p" type="xs:string"/></xs:sequence></xs:complexType>
<xs:complexType name="Named"><xs:attribute name="nil" type="xs:string"/></xs:complexType>`;
const el = (name: string, type: string, more = "") =>
  `<xs:element name="${name}" type="${type}" nillable="true" ${more}/>`;
const schema = (content: string) =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${BASE}<xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element></xs:schema>`;
const seq = (...items: string[]) => `<xs:sequence>${items.join("")}</xs:sequence>`;
const ALL = schema(
  seq(
    el("typed", "Depth"),
    el("deep", "Deeper", 'minOccurs="0"'),
    el("many", "Deeper", 'minOccurs="0" maxOccurs="unbounded"'),
    el("open", "Open", 'minOccurs="0"'),
    el("plain", "Plain", 'minOccurs="0"'),
    el("text", "xs:string", 'minOccurs="0"'),
  ),
);
const CHOICE = schema(
  `<xs:choice minOccurs="0" maxOccurs="unbounded">${el("a", "Deeper")}${el("b", "Plain")}</xs:choice>`,
);
const generate = (xsd: string, options: CodegenOptions = {}) =>
  generateTypesFromXsd("main.xsd", {
    adapter,
    load: () => xsd,
    nilAttributes: "keep",
    ...options,
  });

async function parserOf(xsd: string, options: CodegenOptions = {}) {
  const { code } = await generate(xsd, options);
  const project = await createTestProject({ "model.ts": code });
  const parser = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(parser.diagnostics).toEqual([]);
  await project.write("model.xml.ts", parser.code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return (xml: string, readOptions?: object): string =>
    String(module.fn("buildR")(module.fn("parseR")(xml, adapter, readOptions), adapter));
}

const load = (text: string) => loadSchemaSet("main.xsd", { adapter, load: () => text });
const words = (xml: string) => xml.split(/[\s<>/]+/).toSorted();

describe("nilAttributes: keep", () => {
  it("writes a type with the attributes, also inherited ones, and null without attributes", async () => {
    const { code } = await generate(ALL);
    const plain = code.replaceAll(/\/\*\*.*?\*\/|\s+/gs, " ").replaceAll(/ +/g, " ");
    expect(plain).toContain("deep?: Deeper | DeeperNil;");
    expect(plain).toContain("many?: readonly (Deeper | DeeperNil)[];");
    expect(plain).toContain("open?: Open | OpenNil;");
    expect(plain).toContain("plain?: Plain | null;");
    expect(plain).toContain("text?: string | null;");
    expect(plain).toMatch(/typed: DepthDefault \| DeeperTyped \| \w+Nil;/);
    expect(plain).toMatch(
      /interface DeeperNil \{ readonly nil: true; readonly uom\?: string; readonly id: string; readonly nilReason\?: string; \}/,
    );
  });

  it("changes nothing by default", async () => {
    const { nilAttributes: _, ...rest } = { nilAttributes: "keep" };
    const before = await generateTypesFromXsd("main.xsd", { adapter, load: () => ALL, ...rest });
    expect((await generate(ALL, { nilAttributes: "drop" })).code).toBe(before.code);
    expect(before.code).toContain("deep?: Deeper | null;");
  });

  it("falls back to null for a type with a property nil", async () => {
    const { code } = await generate(schema(seq(el("n", "Named"))));
    expect(code).toContain("n: Named | null;");
  });

  it.each(STYLES)("round-trips as %s", async (style) => {
    const write = await parserOf(ALL, { style });
    const content = `<typed xsi:nil="true" id="1" uom="M"/><deep xsi:nil="true" id="2" nilReason="unknown"/><many id="3">1</many><many xsi:nil="true" id="4" nilReason="x"/><open xsi:nil="true" other="1"/><plain xsi:nil="true"/><text xsi:nil="true"/>`;
    const xml = `<r ${XSI}>${content}</r>`;
    expect(words(write(xml))).toEqual(words(xml));
  });

  it("writes xsi:nil once for a type with xs:anyAttribute, with any prefix", async () => {
    const roundTrip = await parserOf(ALL);
    const namespace = "http://www.w3.org/2001/XMLSchema-instance";
    const xml = roundTrip(
      `<r xmlns:i="${namespace}"><typed id="t">1</typed><open i:nil="true" u="1"/></r>`,
    );
    expect(xml).toContain('<open xsi:nil="true" u="1"/>');
  });

  it("round-trips members of a repeated choice", async () => {
    const write = await parserOf(CHOICE);
    const xml = `<r ${XSI}><a xsi:nil="true" id="1" nilReason="x"/><b xsi:nil="true"/><a id="2">1</a></r>`;
    expect(words(write(xml))).toEqual(words(xml));
  });

  it("requires a required attribute on a nil element too", async () => {
    const write = await parserOf(ALL);
    expect(() => write(`<r ${XSI}><typed xsi:nil="true"/></r>`)).toThrow("@id");
  });

  it.each(STYLES)("gives the schema back with roundTrip, as %s", async (style) => {
    for (const xsd of [ALL, CHOICE]) {
      const { code } = await generate(xsd, { style, roundTrip: true });
      const project = await createTestProject({ "model.ts": code });
      const { model } = project.withProgram(["model.ts"], (program) => extractModel(program));
      const result = generateXsd(model, { adapter });
      expect(result.diagnostics).toEqual([]);
      expect(components(await load(result.documents[0]?.xml ?? ""))).toEqual(
        components(await load(xsd)),
      );
    }
  });

  it("keeps nil elements apart from empty ones and from xsi:nil=false", async () => {
    const write = await parserOf(ALL);
    const typed = `<typed id="1">1</typed>`;
    const read = (more: string, options?: object) =>
      write(`<r ${XSI}>${typed}${more}</r>`, options);
    expect(words(read('<deep xsi:nil="false" id="2">2</deep>'))).toEqual(
      words(`<r ${XSI}>${typed}<deep id="2">2</deep></r>`),
    );
    expect(read('<open xsi:nil="true"/>', { emptyScalars: "absent" })).toContain(
      '<open xsi:nil="true"/>',
    );
  });

  it("round-trips members of a substitution group and of mixed content", async () => {
    const group = `<xs:element name="head" type="Deeper" nillable="true"/>
      <xs:element name="other" type="Deeper" nillable="true" substitutionGroup="head"/>`;
    const substitution = schema(seq('<xs:element ref="head" maxOccurs="9"/>')).replace(
      "</xs:schema>",
      `${group}</xs:schema>`,
    );
    const nils = `<other xsi:nil="true" id="1" uom="M"/><head xsi:nil="true" id="2" nilReason="x"/>`;
    const xml = `<r ${XSI}>${nils}</r>`;
    expect(words((await parserOf(substitution))(xml))).toEqual(words(xml));

    const mixed = schema(seq(el("a", "Deeper"))).replace(
      'name="r"><xs:complexType>',
      'name="r"><xs:complexType mixed="true">',
    );
    const text = `<r ${XSI}>x<a xsi:nil="true" id="1" nilReason="x"/>y</r>`;
    expect(words((await parserOf(mixed))(text))).toEqual(words(text));
  });

  it("keeps the attributes of an inline type", async () => {
    const inline = `<xs:element name="e" nillable="true"><xs:complexType><xs:attribute name="a" type="xs:int"/></xs:complexType></xs:element>`;
    const xml = `<r ${XSI}><e xsi:nil="true" a="1"/></r>`;
    expect(words((await parserOf(schema(seq(inline))))(xml))).toEqual(words(xml));
  });

  it("keeps what the types for xsi:type share, and reports the rest", async () => {
    const write = await parserOf(ALL);
    const reports: unknown[] = [];
    const xml = write(
      `<r ${XSI}><typed xsi:type="Deeper" xsi:nil="true" id="1" uom="M" nilReason="x"/></r>`,
      { onReport: (report: unknown) => reports.push(report) },
    );
    expect(words(xml)).toEqual(words(`<r ${XSI}><typed xsi:nil="true" id="1" uom="M"/></r>`));
    expect(reports).toEqual([
      expect.objectContaining({ reason: "unknownAttribute", name: "nilReason" }),
      expect.objectContaining({
        reason: "unknownAttribute",
        name: "{http://www.w3.org/2001/XMLSchema-instance}type",
      }),
    ]);
  });

  it.each(["drop", "keep"] as const)(
    "reports the xsi:type that is lost, with %s",
    async (nilAttributes) => {
      const xsd = `<xs:schema xmlns:xs="${XSD_NAMESPACE}"><xs:element name="doc"><xs:complexType><xs:sequence>
      <xs:element name="e" type="B" nillable="true"/></xs:sequence></xs:complexType></xs:element>
      <xs:complexType name="B" abstract="true"/>
      <xs:complexType name="D"><xs:complexContent><xs:extension base="B">
        <xs:attribute name="why" type="xs:string"/></xs:extension></xs:complexContent></xs:complexType></xs:schema>`;
      const { code } = await generate(xsd, { nilAttributes });
      const project = await createTestProject({ "model.ts": code });
      const parser = project.withProgram(["model.ts"], (program) =>
        generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
      );
      await project.write("model.xml.ts", parser.code);
      const module = await project.load("model.xml.ts");
      const paths: string[] = [];
      const value = module.fn("parseDoc")(
        `<doc ${XSI}><e xsi:type="D" xsi:nil="true"/></doc>`,
        adapter,
        { onReport: ({ path }: { readonly path: string }) => paths.push(path) },
      );
      expect(paths).toEqual(["/doc/e/@xsi:type"]);
      expect(String(module.fn("buildDoc")(value, adapter))).toContain('<e xsi:nil="true"/>');
    },
  );
});

const enumeration = (value: string) =>
  `<xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="${value}"/></xs:restriction></xs:simpleType>`;
const narrowed = (name: string, attribute: string) =>
  `<xs:complexType name="${name}"><xs:complexContent><xs:restriction base="B">${attribute}</xs:restriction></xs:complexContent></xs:complexType>`;
const nilTypeOf = (code: string): string => /interface \w+Nil \{.*?\n\}/s.exec(code)?.[0] ?? "";
const read = (content: string) => `<r ${XSI}>${content}</r>`;
const messages = async (xsd: string, options?: CodegenOptions) =>
  (await generate(xsd, options)).diagnostics.map(({ message }) => message);

const abstract = (type: string, x: string, y: string) =>
  schema(seq(el("e", "B"))).replace(
    "</xs:schema>",
    `<xs:complexType name="B" abstract="true"><xs:attribute name="a" type="${type}"/></xs:complexType>${narrowed("BX", x)}${narrowed("BY", y)}</xs:schema>`,
  );

describe("attributes that the types for xsi:type declare differently", () => {
  const ENUMS = abstract(
    "xs:string",
    `<xs:attribute name="a" use="required">${enumeration("x")}</xs:attribute>`,
    `<xs:attribute name="a">${enumeration("y")}</xs:attribute>`,
  );

  it("takes what each of them allows", async () => {
    const write = await parserOf(ENUMS);
    for (const [type, a] of [
      ["BX", ' a="x"'],
      ["BY", ' a="y"'],
      ["BY", ""],
    ]) {
      const xml = write(read(`<e xsi:type="${type}" xsi:nil="true"${a}/>`));
      expect(words(xml)).toEqual(words(read(`<e xsi:nil="true"${a}/>`)));
    }
  });

  it("reads a decimal where one of the types has an integer", async () => {
    const xsd = abstract(
      "xs:decimal",
      '<xs:attribute name="a" type="xs:integer"/>',
      '<xs:attribute name="a" type="xs:decimal"/>',
    );
    const write = await parserOf(xsd);
    const xml = read('<e xsi:nil="true" a="1.5"/>');
    expect(words(write(read('<e xsi:type="BY" xsi:nil="true" a="1.5"/>')))).toEqual(words(xml));
  });

  it("has no tags that only one of the types has", async () => {
    const fixed = abstract(
      "xs:string",
      '<xs:attribute name="a" type="xs:string" fixed="x"/>',
      '<xs:attribute name="a" type="xs:string" fixed="y"/>',
    );
    for (const xsd of [ENUMS, fixed]) {
      const { code } = await generate(xsd, { roundTrip: true });
      const nil = nilTypeOf(code);
      expect(nil).toContain("readonly a?: string;");
      expect(nil).not.toMatch(/@const|@xsdAttributes/);
    }
  });
});

describe("a type with a property named nil", () => {
  const LOST = 'the attributes of "n" with xsi:nil are lost, since its type has a property "nil"';
  const choice = `<xs:choice minOccurs="0" maxOccurs="unbounded">${el("n", "Named")}${el("b", "Plain")}</xs:choice>`;

  it.each([
    ["an element", seq(el("n", "Named"))],
    ["a member of a union", choice],
  ])("gives a warning: %s", async (_, content) => {
    const found = await messages(schema(content));
    expect(found).toEqual([expect.stringContaining(LOST)]);
    expect(await messages(schema(content), { nilAttributes: "drop" })).toEqual([]);
  });

  it("gives none when there are no attributes to lose", async () => {
    const plain = schema(seq(el("n", "WithNil"), el("p", "Plain"), el("t", "xs:string"))).replace(
      "</xs:schema>",
      `<xs:complexType name="WithNil">${seq('<xs:element name="nil" type="xs:string"/>')}</xs:complexType></xs:schema>`,
    );
    expect(await messages(plain)).toEqual([]);
  });
});

it("has a type for the option", () => {
  expectTypeOf<CodegenOptions["nilAttributes"]>().toEqualTypeOf<"drop" | "keep" | undefined>();
});

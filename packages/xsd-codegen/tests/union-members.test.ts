/** Members of unions for elements that `xsi:type` or `xsi:nil` can be used on. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel, generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsd, loadSchemaSet } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd, type CodegenOptions, type CodegenStyle } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

const STYLES: readonly CodegenStyle[] = ["interface", "type", "class"];
const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const NIL = 'nillable="true"';

const element = (name: string, type: string, more = ""): string =>
  `<xs:element name="${name}" type="${type}" ${more}/>`;
const sequence = (...particles: readonly string[]): string =>
  `<xs:sequence>${particles.join("")}</xs:sequence>`;
const choice = (...particles: readonly string[]): string =>
  `<xs:choice minOccurs="0" maxOccurs="unbounded">${particles.join("")}</xs:choice>`;
const complexType = (name: string, content: string, more = ""): string =>
  `<xs:complexType name="${name}" ${more}>${content}</xs:complexType>`;
const extension = (base: string, content: string): string =>
  `<xs:complexContent><xs:extension base="${base}">${content}</xs:extension></xs:complexContent>`;
const B = element("b", "xs:string");
const Z = element("z", "xs:string");

/** `T` with a `p`, and `D` that adds a `w`. */
const TYPES =
  complexType("T", sequence(element("p", "xs:string"))) +
  complexType("D", extension("T", sequence(element("w", "xs:string"))));

const schema = (content: string, types = TYPES): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${types}${content}</xs:schema>`;
const rootOf = (content: string, more = ""): string =>
  `<xs:element name="r"><xs:complexType ${more}>${content}</xs:complexType></xs:element>`;
/** `r` extends a type with the base's content. */
const extending = (base: string, own: string): string =>
  complexType("Base", base) + rootOf(extension("Base", own));

const generate = (xsd: string, options: CodegenOptions = {}) =>
  generateTypesFromXsd("main.xsd", { adapter, load: () => xsd, ...options });

const loadText = (text: string) => loadSchemaSet("main.xsd", { adapter, load: () => text });

/** Generates a parser, checks that everything compiles, and gives a function that reads and writes. */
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
  return (xml: string): string =>
    String(module.fn("buildR")(module.fn("parseR")(xml, adapter), adapter));
}

const root = (content: string): string => `<r ${XSI}>${content}</r>`;
const DERIVED = '<a xsi:type="D"><p>1</p><w>2</w></a>';
const NIL_A = '<a xsi:nil="true"/>';

describe("the members for an element in a union", () => {
  it("are one for each type, and one for a nil element", async () => {
    const { code, diagnostics } = await generate(schema(rootOf(choice(element("a", "T", NIL), B))));
    expect(diagnostics).toEqual([]);
    expect(code).toContain("items?: readonly (RA | RAD | RANil | RB)[];");
    const plain = code.replaceAll(/\s+/g, " ");
    expect(plain).toContain(
      'export interface RA extends T { /** @xmlKind */ readonly kind: "a"; /** @xmlType */ readonly xsiType?: "T"; }',
    );
    expect(plain).toContain(
      'export interface RAD extends D { /** @xmlKind */ readonly kind: "a"; /** @xmlType */ readonly xsiType: "D"; }',
    );
    expect(plain).toContain(
      'export interface RANil { /** @xmlKind */ readonly kind: "a"; /** @xmlNil */ readonly nil: true; }',
    );
  });

  it("are one when the element has one type and cannot be nil", async () => {
    const { code } = await generate(schema(rootOf(choice(element("a", "D"), B))));
    expect(code).toContain("items?: readonly (RA | RB)[];");
    expect(code).not.toMatch(/xsiType|nil/);
  });

  const NILLABLE = [element("a", "T", NIL), B] as const;
  it.each<[string, string, readonly string[]]>([
    [
      "a repeated choice",
      rootOf(choice(...NILLABLE)),
      [`${DERIVED}<b>x</b>${NIL_A}<a><p>1</p></a>`, '<a xsi:type="T"><p>1</p></a>'],
    ],
    [
      "a nillable xs:string",
      rootOf(choice(element("a", "xs:string", NIL), B)),
      [`${NIL_A}<a>1</a>`],
    ],
    ["a nillable xs:int", rootOf(choice(element("a", "xs:int", NIL), B)), [`${NIL_A}<a>1</a>`]],
    [
      "a merged element",
      rootOf(sequence(choice(...NILLABLE), Z, element("a", "T", NIL))),
      [`${DERIVED}${NIL_A}<z>x</z>`],
    ],
    [
      "a base type's element, then a repeated choice",
      extending(sequence(element("a", "T", NIL)), choice(...NILLABLE)),
      [DERIVED, NIL_A],
    ],
    [
      "a base type's repeated choice, then an element",
      extending(choice(...NILLABLE), sequence(element("a", "T", NIL))),
      [DERIVED, NIL_A],
    ],
    ["mixed content", rootOf(choice(...NILLABLE), 'mixed="true"'), [`x${DERIVED}y${NIL_A}`]],
    [
      "a nillable element of an anonymous type",
      rootOf(
        choice(
          `<xs:element name="a" ${NIL}><xs:complexType>${sequence(Z)}</xs:complexType></xs:element>`,
          B,
        ),
      ),
      [`${NIL_A}<a><z>1</z></a>`],
    ],
    [
      "a substitution group",
      `${element("h", "T", NIL)}${element("g", "T", `${NIL} substitutionGroup="h"`)}${rootOf(
        sequence('<xs:element ref="h" maxOccurs="9"/>'),
      )}`,
      ['<h xsi:nil="true"/><g xsi:nil="true"/><g><p>1</p></g>'],
    ],
  ])("are read and written back: %s", async (_label, content, documents) => {
    for (const style of STYLES) {
      const write = await parserOf(schema(content), { style });
      for (const document of documents) {
        expect(write(root(document))).toBe(root(document));
      }
    }
  });

  it.each<[string, string]>([
    [
      "in one type",
      rootOf(sequence(choice(element("a", "xs:int"), B), Z, element("a", "xs:int", NIL))),
    ],
    [
      "in a base type",
      extending(sequence(element("a", "xs:int", NIL), Z), choice(element("a", "xs:int"), B)),
    ],
    [
      "in an extension",
      extending(
        sequence(choice(element("a", "xs:int"), B), Z),
        sequence(element("a", "xs:int", NIL)),
      ),
    ],
    [
      "in the second of two unions",
      extending(
        sequence(choice(element("a", "xs:int"), B), Z),
        choice(element("a", "xs:int", NIL), B),
      ),
    ],
    [
      "in one of two choices",
      rootOf(sequence(choice(choice(element("a", "xs:int"), B), element("a", "xs:int", NIL)), Z)),
    ],
  ])("have a nil one when only one declaration is nillable: %s", async (_label, content) => {
    const write = await parserOf(schema(content));
    const xml = root(`${NIL_A}<a>1</a><z>x</z>`);
    expect(write(xml)).toBe(xml);
  });

  it("need xsi:type for an abstract type", async () => {
    const types =
      TYPES.replace('name="T"', 'name="T" abstract="true"') + complexType("E", extension("T", ""));
    const xsd = schema(rootOf(choice(element("a", "T", NIL), B)), types);
    const { code } = await generate(xsd);
    expect(code).toContain("items?: readonly (RAD | RAE | RANil | RB)[];");
    const write = await parserOf(xsd);
    expect(write(root(DERIVED + NIL_A))).toBe(root(DERIVED + NIL_A));
    expect(() => write(root("<a><p>1</p></a>"))).toThrow("/r/a[0]: missing xsi:type");
  });

  it("are only the nil one for an abstract type without others", async () => {
    const types = complexType("T", sequence(element("p", "xs:string")), 'abstract="true"');
    const write = await parserOf(schema(rootOf(choice(element("a", "T", NIL), B)), types));
    expect(write(root(NIL_A))).toBe(root(NIL_A));
  });

  it("fail for an unknown xsi:type", async () => {
    const write = await parserOf(schema(rootOf(choice(element("a", "T"), B))));
    expect(() => write(root('<a xsi:type="Nope"/>'))).toThrow('/r/a[0]: unknown xsi:type "Nope"');
  });

  it("keep the declared type for a global element", async () => {
    const write = await parserOf(
      schema(element("a", "T") + rootOf(choice('<xs:element ref="a"/>', B))),
    );
    expect(write(root(DERIVED))).toBe("<r><a><p>1</p></a></r>");
  });

  it("match a type of the target namespace", async () => {
    const xsd = schema(rootOf(choice(element("a", "t:T", NIL), B)))
      .replace(
        "<xs:schema ",
        '<xs:schema xmlns:t="urn:t" targetNamespace="urn:t" elementFormDefault="qualified" ',
      )
      .replace('base="T"', 'base="t:T"');
    const write = await parserOf(xsd);
    const xml = write(
      `<r xmlns="urn:t" ${XSI}><a xsi:type="D"><p>1</p><w>2</w></a><a xsi:nil="1"/></r>`,
    );
    expect(xml).toMatch(
      /<(\w+):a xsi:type="\1:D"><\1:p>1<\/\1:p><\1:w>2<\/\1:w><\/\1:a><\1:a xsi:nil="true"\/>/,
    );
  });

  it("are written by generateXsd as one element", async () => {
    const xsd = schema(
      rootOf(sequence(choice(element("a", "T", NIL), B), Z)) + element("g", "xs:string", NIL),
    );
    for (const style of STYLES) {
      const { code } = await generate(xsd, { style, roundTrip: true });
      const project = await createTestProject({ "model.ts": code });
      const { model } = project.withProgram(["model.ts"], (program) => extractModel(program));
      const result = generateXsd(model, { adapter });
      expect(result.diagnostics).toEqual([]);
      expect(components(await loadText(result.documents[0]?.xml ?? ""))).toEqual(
        components(await loadText(xsd)),
      );
    }
  });
});

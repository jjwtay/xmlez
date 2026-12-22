/** `@xmlInteger` on the integer types, which stay `number`. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd, type CodegenOptions, type CodegenStyle } from "@xmlez/xsd-codegen";

import { createTestProject } from "./helpers.js";

const INEXACT = "9007199254740993";

const schema = (content: string): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${content}</xs:schema>`;

const XSD = schema(`
  <xs:simpleType name="Count"><xs:restriction base="xs:long"/></xs:simpleType>
  <xs:simpleType name="Whole">
    <xs:restriction base="xs:decimal"><xs:fractionDigits value="0"/></xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="Counts"><xs:list itemType="Count"/></xs:simpleType>
  <xs:simpleType name="All">
    <xs:restriction base="xs:string"><xs:enumeration value="all"/></xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="CountOrAll"><xs:union memberTypes="Count All"/></xs:simpleType>
  <xs:simpleType name="AnyInteger"><xs:union memberTypes="xs:int xs:long"/></xs:simpleType>
  <xs:simpleType name="AnyNumber"><xs:union memberTypes="xs:int xs:double"/></xs:simpleType>
  <xs:complexType name="Text">
    <xs:simpleContent><xs:extension base="xs:integer"/></xs:simpleContent>
  </xs:complexType>
  <xs:element name="r">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="integer" type="xs:integer"/>
        <xs:element name="int" type="xs:int"/>
        <xs:element name="count" type="Count"/>
        <xs:element name="whole" type="Whole"/>
        <xs:element name="counts" type="Counts"/>
        <xs:element name="countOrAll" type="CountOrAll"/>
        <xs:element name="anyInteger" type="AnyInteger"/>
        <xs:element name="many" type="xs:unsignedLong" maxOccurs="unbounded"/>
        <xs:element name="nil" type="xs:integer" nillable="true"/>
        <xs:element name="text" type="Text"/>
        <xs:element name="anyNumber" type="AnyNumber"/>
        <xs:element name="double" type="xs:double"/>
        <xs:element name="decimal" type="xs:decimal"/>
        <xs:element name="string" type="xs:string"/>
        <xs:element name="listed" type="Counts" maxOccurs="unbounded"/>
      </xs:sequence>
      <xs:attribute name="attribute" type="xs:integer"/>
      <xs:attribute name="other" type="xs:float"/>
    </xs:complexType>
  </xs:element>`);

const INTEGERS = [
  "integer",
  "int",
  "count",
  "whole",
  "counts",
  "countOrAll",
  "anyInteger",
  "many",
  "nil",
  "value",
  "attribute",
];

const generate = (xsd: string, options: CodegenOptions = {}) =>
  generateTypesFromXsd("main.xsd", { adapter, load: () => xsd, ...options });

/** The names of the properties that have `@xmlInteger`. */
const tagged = (code: string): string[] =>
  [...code.matchAll(/\/\*\*((?:(?!\*\/).)*)\*\/\s*(?:declare )?readonly (\w+)/gs)].flatMap(
    (match) => (match[1]?.includes("@xmlInteger") === true ? [match[2] ?? ""] : []),
  );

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

describe("@xmlInteger", () => {
  const styles: readonly CodegenStyle[] = ["interface", "type", "class"];

  it.each(styles)("is on every property with an integer type: %s", async (style) => {
    for (const jsonSchema of [true, false]) {
      const { code } = await generate(XSD, { style, jsonSchema });
      expect(tagged(code).toSorted()).toEqual(INTEGERS.toSorted());
    }
  });

  it("does not change the TypeScript types", async () => {
    const { code } = await generate(XSD);
    expect(code).toContain("readonly integer: number;");
    expect(code).toContain('export type CountOrAll = number | "all";');
  });

  it.each([
    [false, 'type="xs:integer"'],
    [true, "fractionDigits"],
  ])(
    "keeps the schema of a decimal without fraction digits: roundTrip %s",
    async (roundTrip, expected) => {
      const { code } = await generate(
        schema(`<xs:element name="r"><xs:complexType><xs:sequence>
        <xs:element name="n"><xs:simpleType><xs:restriction base="xs:decimal">
          <xs:fractionDigits value="0"/></xs:restriction></xs:simpleType></xs:element>
      </xs:sequence></xs:complexType></xs:element>`),
        { roundTrip },
      );
      expect(tagged(code)).toEqual(["n"]);
      const project = await createTestProject({ "model.ts": code });
      const { documents } = generateXsdFromFiles({ files: [project.file("model.ts")], adapter });
      const [document] = documents;
      expect(document?.xml).toContain(expected);
      expect(document?.xml.includes("xs:integer")).toBe(!roundTrip);
    },
  );

  it("makes the parser report an integer that number would change", async () => {
    const read = await parserOf(
      schema(`<xs:element name="r"><xs:complexType><xs:sequence>
        <xs:element name="n" type="xs:long"/><xs:element name="d" type="xs:double"/>
      </xs:sequence></xs:complexType></xs:element>`),
    );
    const xml = (n: string): string => `<r><n>${n}</n><d>${INEXACT}</d></r>`;
    expect(() => read(xml(INEXACT))).toThrow(`/r/n: ${INEXACT} cannot be read exactly as a number`);
    expect(read(xml(INEXACT), { inexactIntegers: "round" })).toBe(
      "<r><n>9007199254740992</n><d>9007199254740992</d></r>",
    );
  });

  it("is on the text of an element in a union", async () => {
    const { code } = await generate(
      schema(`<xs:element name="r"><xs:complexType><xs:choice maxOccurs="unbounded">
        <xs:element name="a" type="xs:long"/><xs:element name="b" type="xs:string"/>
      </xs:choice></xs:complexType></xs:element>`),
    );
    expect(tagged(code)).toEqual(["value"]);
  });

  it("does not let a type hide the BigInt that the parser uses", async () => {
    const read = await parserOf(
      schema(`<xs:complexType name="BigInt"><xs:sequence>
        <xs:element name="n" type="xs:long"/></xs:sequence></xs:complexType>
        <xs:element name="r"><xs:complexType><xs:sequence>
        <xs:element name="b" type="BigInt"/></xs:sequence></xs:complexType></xs:element>`),
    );
    const xml = "<r><b><n>9007199254740992</n></b></r>";
    expect(read(xml)).toBe(xml);
  });
});

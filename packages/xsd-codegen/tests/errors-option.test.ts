/** The read option `errors: "report"` with the types of a schema, whose defaults are `@default` tags. */

import type { XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE } from "@xmlez/xsd";
import { beforeAll, describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { createTestProject } from "./helpers.js";

/** `width` is optional and has a default, like `gx:outerWidth` in KML. */
const XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:element name="extension" abstract="true" type="xs:anySimpleType"/>
  <xs:element name="width" type="xs:float" default="0" substitutionGroup="extension"/>
  <xs:element name="mode" type="xs:string" substitutionGroup="extension"/>
  <xs:element name="r">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="count" type="xs:int" default="1"/>
        <xs:element ref="extension" minOccurs="0" maxOccurs="unbounded"/>
      </xs:sequence>
      <xs:attribute name="size" type="xs:int" default="5"/>
    </xs:complexType>
  </xs:element>
</xs:schema>`;

let read: (xml: string) => readonly [written: string, reports: readonly string[]];

beforeAll(async () => {
  const { code } = await generateTypesFromXsd("main.xsd", { adapter, load: () => XSD });
  const project = await createTestProject({ "model.ts": code });
  const parser = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(parser.diagnostics).toEqual([]);
  await project.write("model.xml.ts", parser.code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  read = (xml) => {
    const reports: string[] = [];
    const onReport = ({ reason, path }: XmlReadReport): number => reports.push(`${reason} ${path}`);
    const value = module.fn("parseR")(xml, adapter, { errors: "report", onReport });
    return [String(module.fn("buildR")(value, adapter)), reports];
  };
}, 60_000);

describe("the default of a schema", () => {
  it.each(["<width>foo</width>", "<width/>"])(
    "is not used for an optional element: %s",
    (element) => {
      expect(read(`<r><count>2</count>${element}<mode>a</mode></r>`)).toEqual([
        "<r><count>2</count><mode>a</mode></r>",
        ["invalid /r/width[0]"],
      ]);
    },
  );

  it("is not used for an optional attribute", () => {
    expect(read('<r size="x"><count>2</count></r>')).toEqual([
      "<r><count>2</count></r>",
      ["invalid /r/@size"],
    ]);
    expect(read("<r><count>2</count></r>")).toEqual(["<r><count>2</count></r>", []]);
  });

  it("is used for a required element", () => {
    expect(read("<r><count>x</count></r>")).toEqual([
      "<r><count>1</count></r>",
      ["defaultUsed /r/count"],
    ]);
  });
});

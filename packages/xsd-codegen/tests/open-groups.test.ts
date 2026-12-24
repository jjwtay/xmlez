/** The `openGroups` option: a tag for required references to abstract heads. */

import type { XmlReadOptions, XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel, generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsd, loadSchemaSet } from "@xmlez/xsd";
import { describe, expect, expectTypeOf, it } from "vitest";

import { generateTypesFromXsd, type CodegenOptions, type CodegenStyle } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

const STYLES: readonly CodegenStyle[] = ["interface", "type", "class"];
const TAG = "@xmlOpenGroup";

const HEADS = `
<xs:element name="AbstractExtension" abstract="true"/>
<xs:element name="eventExtension" type="Named" substitutionGroup="AbstractExtension"/>
<xs:element name="otherExtension" type="Named" substitutionGroup="AbstractExtension"/>
<xs:element name="AbstractSingle" abstract="true"/>
<xs:element name="onlyOne" type="Named" substitutionGroup="AbstractSingle"/>
<xs:element name="AbstractCode" type="xs:int" abstract="true"/>
<xs:element name="code" type="xs:int" substitutionGroup="AbstractCode"/>
<xs:element name="AbstractEmpty" abstract="true"/>
<xs:element name="Concrete" type="Named"/>
<xs:element name="substitute" type="Named" substitutionGroup="Concrete"/>
<xs:complexType name="Named"><xs:attribute name="n" type="xs:string"/></xs:complexType>`;

const schema = (content: string): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns="urn:f" targetNamespace="urn:f" elementFormDefault="qualified">${HEADS}
<xs:element name="feature"><xs:complexType><xs:sequence>${content}</xs:sequence></xs:complexType></xs:element></xs:schema>`;

const ref = (name: string, more = ""): string => `<xs:element ref="${name}" ${more}/>`;
const extension = (content: string): string =>
  `<xs:element name="extension" minOccurs="0" maxOccurs="unbounded"><xs:complexType><xs:sequence>${content}</xs:sequence></xs:complexType></xs:element>`;

const generate = (xsd: string, options: CodegenOptions = {}) =>
  generateTypesFromXsd("main.xsd", { adapter, load: () => xsd, openGroups: true, ...options });

async function parserOf(code: string) {
  const project = await createTestProject({ "model.ts": code });
  const parser = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(parser.diagnostics).toEqual([]);
  await project.write("model.xml.ts", parser.code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return (xml: string, options: XmlReadOptions = {}): unknown =>
    module.fn("parseFeature")(xml, adapter, options);
}

const settle = (text: string) =>
  text.replaceAll(/\/\*\*|\*\/|^\s*\*/gm, "").replaceAll(/\s+/g, " ");
const load = (text: string) => loadSchemaSet("main.xsd", { adapter, load: () => text });
const tags = (code: string): number => code.split(TAG).length - 1;

describe("openGroups", () => {
  it.each([
    ["a required head with members", ref("AbstractExtension")],
    ["a required head with one member", ref("AbstractSingle")],
    ["a required head with one member of a simple type", ref("AbstractCode")],
  ])("tags %s, and changes nothing else", async (_label, content) => {
    const { code } = await generate(schema(content));
    const { code: plain } = await generate(schema(content), { openGroups: false });
    expect(tags(code)).toBe(1);
    expect(tags(plain)).toBe(0);
    expect(plain).toBe(
      (await generateTypesFromXsd("main.xsd", { adapter, load: () => schema(content) })).code,
    );
    expect(settle(code).replaceAll(`${TAG} `, "")).toBe(settle(plain));
  });

  it.each([
    ["an optional head", ref("AbstractExtension", 'minOccurs="0"')],
    ["a repeated head", ref("AbstractExtension", 'maxOccurs="unbounded"')],
    ["a head that occurs twice", ref("AbstractExtension") + ref("AbstractExtension")],
    ["a head in a choice", `<xs:choice>${ref("AbstractExtension")}${ref("Concrete")}</xs:choice>`],
    ["a head without members", ref("AbstractEmpty")],
    ["a head that is not abstract", ref("Concrete")],
    ["a member of a group", ref("eventExtension")],
    ["a local element", '<xs:element name="local" type="Named"/>'],
  ])("does not tag %s", async (_label, content) => {
    expect(tags((await generate(schema(content))).code)).toBe(0);
  });

  it.each(STYLES)(
    "reads an unknown member as the option says (%s)",
    async (style) => {
      for (const member of ["AbstractExtension", "AbstractSingle", "AbstractCode"]) {
        const xsd = schema(`<xs:element name="name" type="xs:string"/>${extension(ref(member))}`);
        const parse = await parserOf((await generate(xsd, { style })).code);
        const xml = `<feature xmlns="urn:f"><name>n</name><extension><v:vendorExtension xmlns:v="urn:vendor"/></extension></feature>`;
        expect(() => parse(xml)).toThrow("missing required value");
        const reports: string[] = [];
        const onReport = ({ reason, path }: XmlReadReport) => reports.push(`${reason} ${path}`);
        expect(parse(xml, { unknownMembers: "leaveOut", onReport })).toMatchObject({ name: "n" });
        expect(parse(xml, { unknownMembers: "leaveOut" })).not.toHaveProperty("extension");
        expect(reports).toEqual(["unknownElement /feature/extension[0]/vendorExtension"]);
      }
    },
    60_000,
  );

  it("reads the example of the issue, in no namespace", async () => {
    const xsd = schema(
      `<xs:element name="name" type="xs:string"/>${extension(ref("AbstractExtension"))}`,
    )
      .replace('targetNamespace="urn:f"', "")
      .replace('xmlns="urn:f"', "");
    const parse = await parserOf((await generate(xsd)).code);
    const read = (members: string) =>
      parse(`<feature><name>A</name><extension>${members}</extension></feature>`, {
        unknownMembers: "leaveOut",
      });
    const foreign = '<v:vendorExtension xmlns:v="urn:vendor"/>';
    const message = "/feature/extension[0]: missing required value";
    expect(read(foreign)).toEqual({ kind: "feature", name: "A" });
    expect(() => read("")).toThrow(message);
    expect(() => read("<evntExtension/>")).toThrow(message);
    expect(() => read(`${foreign}<evntExtension/>`)).toThrow(message);
  });

  it("leaves a list of members as it is", async () => {
    const xsd = schema(ref("AbstractExtension", 'maxOccurs="unbounded"'));
    const parse = await parserOf((await generate(xsd)).code);
    const xml = `<feature xmlns="urn:f"><v:a xmlns:v="urn:vendor"/><evntExtension/></feature>`;
    for (const unknownMembers of ["error", "leaveOut"] as const) {
      const reports: string[] = [];
      const onReport = ({ reason, path }: XmlReadReport) => reports.push(`${reason} ${path}`);
      expect(parse(xml, { unknownMembers, onReport })).toEqual({
        kind: "feature",
        AbstractExtension: [],
      });
      expect(reports).toEqual([
        "unknownElement /feature/a",
        "unknownElement /feature/evntExtension",
      ]);
    }
  });

  it("writes the same schema back with roundTrip", async () => {
    const xsd = schema(extension(ref("AbstractExtension")) + ref("AbstractSingle"));
    const { code } = await generate(xsd, { roundTrip: true });
    expect(tags(code)).toBe(2);
    const project = await createTestProject({ "model.ts": code });
    const written = project.withProgram(["model.ts"], (program) =>
      generateXsd(extractModel(program).model, { adapter }),
    );
    expect(written.diagnostics).toEqual([]);
    const [document] = written.documents;
    expect(components(await load(document?.xml ?? ""))).toEqual(components(await load(xsd)));
  });

  it("is a boolean", () => {
    expectTypeOf<CodegenOptions["openGroups"]>().toEqualTypeOf<boolean | undefined>();
  });
});

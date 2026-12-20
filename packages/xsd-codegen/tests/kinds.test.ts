import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE } from "@xmlez/xsd";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  generateTypesFromXsd,
  runCli,
  type CodegenOptions,
  type CodegenResult,
} from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject } from "./helpers.js";

/** As KML and its Google extensions: the extension's elements substitute the base schema's. */
const KML_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:kml="urn:kml"
    targetNamespace="urn:kml" elementFormDefault="qualified">
  <xs:element name="camera" type="kml:CameraType"/>
  <xs:complexType name="CameraType">
    <xs:sequence>
      <xs:element ref="kml:altitudeModeGroup" minOccurs="0"/>
      <xs:element ref="kml:timeGroup" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
  </xs:complexType>
  <xs:complexType name="ViewType">
    <xs:sequence>
      <xs:element ref="kml:altitudeModeGroup" minOccurs="0"/>
    </xs:sequence>
  </xs:complexType>
  <xs:element name="altitudeModeGroup" abstract="true"/>
  <xs:element name="altitudeMode" type="kml:modeEnum" substitutionGroup="kml:altitudeModeGroup"/>
  <xs:simpleType name="modeEnum">
    <xs:restriction base="xs:string">
      <xs:enumeration value="absolute"/>
      <xs:enumeration value="clampToGround"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:element name="timeGroup" type="kml:TimeType" abstract="true"/>
  <xs:complexType name="TimeType">
    <xs:sequence><xs:element name="when" type="xs:string" minOccurs="0"/></xs:sequence>
  </xs:complexType>
  <xs:element name="TimeStamp" type="kml:TimeType" substitutionGroup="kml:timeGroup"/>
</xs:schema>`;

const GX_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:kml="urn:kml" xmlns:gx="urn:gx"
    targetNamespace="urn:gx" elementFormDefault="qualified">
  <xs:import namespace="urn:kml" schemaLocation="kml.xsd"/>
  <xs:element name="altitudeMode" type="gx:modeEnum" substitutionGroup="kml:altitudeModeGroup"/>
  <xs:simpleType name="modeEnum">
    <xs:restriction base="xs:string">
      <xs:enumeration value="clampToSeaFloor"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:element name="TimeStamp" type="kml:TimeType" substitutionGroup="kml:timeGroup"/>
</xs:schema>`;

const CAMERA_XML =
  `<kml:camera xmlns:kml="urn:kml" xmlns:gx="urn:gx">` +
  `<gx:altitudeMode>clampToSeaFloor</gx:altitudeMode>` +
  `<gx:TimeStamp><kml:when>now</kml:when></gx:TimeStamp>` +
  `<kml:TimeStamp><kml:when>then</kml:when></kml:TimeStamp>` +
  `</kml:camera>`;

function generateGx(options: CodegenOptions = {}): Promise<CodegenResult> {
  return generateTypesFromXsd("gx.xsd", {
    ...options,
    adapter: fastXmlParserAdapter,
    load: (location) => (location === "gx.xsd" ? GX_XSD : KML_XSD),
  });
}

async function parserFor(code: string) {
  const project = await createTestProject({ "model.ts": code });
  const parser = generate({
    files: [project.file("model.ts")],
    outFile: project.file("model.xml.ts"),
    compilerOptions: STRICT_OPTIONS,
  });
  return { project, parser };
}

const SHARED_MODE =
  'complexType "CameraType": elements {urn:kml}altitudeMode and {urn:gx}altitudeMode ' +
  'of the union "altitudeModeGroup" share the kind "altitudeMode"; ' +
  "give them different kinds with kindPrefixes or kindNames";

const SHARED_TIME =
  'complexType "CameraType": elements {urn:kml}TimeStamp and {urn:gx}TimeStamp ' +
  'of the union "timeGroup" share the kind "TimeStamp"; ' +
  "give them different kinds with kindPrefixes or kindNames";

describe("kinds of same-named elements", () => {
  it("warns once for each pair of elements of a union that share a kind", async () => {
    const { code, diagnostics } = await generateGx();
    expect(diagnostics).toEqual([
      { severity: "warning", location: "kml.xsd", message: SHARED_MODE },
      { severity: "warning", location: "kml.xsd", message: SHARED_TIME },
    ]);
    // Without the options, the output is as it was.
    expect(code.match(/\/\*\* @xmlKind \*\/\n {2}readonly kind: "altitudeMode";/g)).toHaveLength(2);
    const { parser } = await parserFor(code);
    expect(new Set(parser.diagnostics.map((diagnostic) => diagnostic.message))).toEqual(
      new Set([
        'Union members share the @xmlKind "altitudeMode"',
        'Union members share the @xmlKind "TimeStamp"',
      ]),
    );
  });

  it("prefixes the kinds of a namespace's elements with kindPrefixes", async () => {
    const { code, diagnostics } = await generateGx({ kindPrefixes: { "urn:gx": "gx" } });
    expect(diagnostics).toEqual([]);
    expect(code).toContain(`/**
 * @xmlRoot altitudeMode
 * @xmlNamespace urn:gx gx
 */
export interface AltitudeModeElement {
  /** @xmlKind altitudeMode */
  readonly kind: "gx:altitudeMode";`);
    expect(code).toContain(`/**
 * @xmlRoot altitudeMode
 * @xmlNamespace urn:kml kml
 */
export interface AltitudeMode {
  /** @xmlKind */
  readonly kind: "altitudeMode";`);
    expect(code).toContain(`  /** @xmlKind TimeStamp */
  readonly kind: "gx:TimeStamp";`);
  });

  it("generates a parser and builder that keep each element's namespace", async () => {
    const { code } = await generateGx({ kindPrefixes: { "urn:gx": "gx" } });
    const { project, parser } = await parserFor(code);
    expect(parser.diagnostics).toEqual([]);
    await project.write("model.xml.ts", parser.code);
    expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
    const module = await project.load("model.xml.ts");
    const camera = module.fn("parseCamera")(CAMERA_XML, fastXmlParserAdapter);
    expect(camera).toEqual({
      kind: "camera",
      altitudeModeGroup: { kind: "gx:altitudeMode", value: "clampToSeaFloor" },
      timeGroup: [
        { kind: "gx:TimeStamp", when: "now" },
        { kind: "TimeStamp", when: "then" },
      ],
    });
    expect(module.fn("buildCamera")(camera, fastXmlParserAdapter)).toBe(CAMERA_XML);
  }, 60_000);

  it("renames the kind of one element with kindNames, which wins over a prefix", async () => {
    const renamed = await generateGx({
      kindNames: { "{urn:gx}altitudeMode": "gxAltitudeMode" },
    });
    expect(renamed.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([SHARED_TIME]);
    expect(renamed.code).toContain(`  /** @xmlKind altitudeMode */
  readonly kind: "gxAltitudeMode";`);

    const both = await generateGx({
      kindPrefixes: { "urn:gx": "gx" },
      kindNames: { "{urn:gx}altitudeMode": "gxAltitudeMode" },
    });
    expect(both.diagnostics).toEqual([]);
    expect(both.code).toContain(`readonly kind: "gxAltitudeMode";`);
    expect(both.code).toContain(`readonly kind: "gx:TimeStamp";`);
    expect(both.code).not.toContain(`"gx:altitudeMode"`);
  });

  it("warns when the options make two kinds the same", async () => {
    const { diagnostics } = await generateGx({
      kindPrefixes: { "urn:gx": "gx" },
      kindNames: { "{urn:kml}TimeStamp": "gx:TimeStamp" },
    });
    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      SHARED_TIME.replace('share the kind "TimeStamp"', 'share the kind "gx:TimeStamp"'),
    ]);
  });

  it("names the kinds of local elements in repeated choices", async () => {
    const { code, diagnostics } = await generateTypesFromXsd("main.xsd", {
      adapter: fastXmlParserAdapter,
      load: () => `<xs:schema xmlns:xs="${XSD_NAMESPACE}" targetNamespace="urn:t">
  <xs:complexType name="Log">
    <xs:choice maxOccurs="unbounded">
      <xs:element name="info" type="xs:string" form="qualified"/>
      <xs:element name="error" type="xs:string"/>
    </xs:choice>
  </xs:complexType>
</xs:schema>`,
      kindPrefixes: { "urn:t": "t" },
      kindNames: { error: "failure" },
    });
    expect(diagnostics).toEqual([]);
    expect(code).toContain(`  /** @xmlKind info */
  readonly kind: "t:info";`);
    expect(code).toContain(`  /** @xmlKind error */
  readonly kind: "failure";`);
  });

  it("has typed options", () => {
    expectTypeOf<CodegenOptions["kindPrefixes"]>().toEqualTypeOf<
      Readonly<Record<string, string>> | undefined
    >();
    expectTypeOf<CodegenOptions["kindNames"]>().toEqualTypeOf<
      Readonly<Record<string, string>> | undefined
    >();
  });
});

/** Runs the command line on the schemas, writing `gx.ts`. */
async function run(args: readonly string[]) {
  const project = await createTestProject({ "gx.xsd": GX_XSD, "kml.xsd": KML_XSD });
  const stderr: string[] = [];
  const code = await runCli(["gx.xsd", "-o", "gx.ts", ...args], {
    cwd: project.dir,
    stdout: () => undefined,
    stderr: (line) => stderr.push(line),
  });
  return { project, code, stderr };
}

describe("xsd-codegen --kind-prefix and --kind-name", () => {
  it("fails with --strict while kinds collide", async () => {
    const { code, stderr } = await run(["--strict"]);
    expect(code).toBe(1);
    expect(stderr).toEqual([
      `kml.xsd: warning: ${SHARED_MODE}`,
      `kml.xsd: warning: ${SHARED_TIME}`,
      "Found 2 warnings.",
    ]);
  });

  it("passes the options on, each any number of times", async () => {
    const { project, code, stderr } = await run([
      "--strict",
      "--kind-prefix",
      "urn:gx=gx",
      "--kind-prefix",
      "urn:other=o",
      "--kind-name",
      "{urn:gx}altitudeMode=gxAltitudeMode",
    ]);
    expect(stderr).toEqual([]);
    expect(code).toBe(0);
    const expected = await generateTypesFromXsd(project.file("gx.xsd"), {
      adapter: fastXmlParserAdapter,
      load: (location) => readFile(location, "utf8"),
      kindPrefixes: { "urn:gx": "gx", "urn:other": "o" },
      kindNames: { "{urn:gx}altitudeMode": "gxAltitudeMode" },
    });
    const written = await readFile(project.file("gx.ts"), "utf8");
    expect(written).toBe(expected.code);
    expect(written).toContain(`readonly kind: "gxAltitudeMode";`);
    expect(written).toContain(`readonly kind: "gx:TimeStamp";`);
  });

  it.each([
    [["--kind-prefix", "urn:gx"], "--kind-prefix must be <namespace>=<prefix>, got 'urn:gx'"],
    [["--kind-prefix", "=gx"], "--kind-prefix must be <namespace>=<prefix>, got '=gx'"],
    [["--kind-name", "altitudeMode="], "--kind-name must be <element>=<kind>, got 'altitudeMode='"],
  ])("rejects %j", async (args, message) => {
    const { code, stderr } = await run(args);
    expect(code).toBe(2);
    expect(stderr).toEqual([`xsd-codegen: ${message}`, "Run xsd-codegen --help for usage."]);
  });
});

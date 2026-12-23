/** Enumerations that restrict a union of numbers and strings. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles, loadSchemaSet } from "@xmlez/xsd";
import { beforeAll, describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject, type LoadedModule } from "./helpers.js";

const enumeration = (base: string, ...values: readonly string[]): string =>
  `<xs:restriction base="${base}">${values
    .map((value) => `<xs:enumeration value="${value}"/>`)
    .join("")}</xs:restriction>`;

const union = (name: string, numbers: string, ...strings: readonly string[]): string =>
  `<xs:simpleType name="${name}"><xs:union memberTypes="${numbers}">
    <xs:simpleType>${enumeration("xs:string", ...strings)}</xs:simpleType>
  </xs:union></xs:simpleType>`;

/** Restrictions of `Size`, `One` and `Real`, and the types they are to have. */
const TYPES: readonly (readonly [name: string, base: string, values: string[], type: string])[] = [
  ["StringAndNumber", "Size", ["x", "1"], 'number | "x"'],
  ["OnlyString", "Size", ["x"], '"x"'],
  ["OnlyNumbers", "Size", ["1", "2"], "number"],
  // The base has "1" as a string too: 01 is still the number.
  ["SharedAndString", "One", ["1", "x"], 'number | "1" | "x"'],
  ["Shared", "One", ["1"], 'number | "1"'],
  ["Infinite", "Real", ["INF", "auto"], 'number | "auto"'],
  ["Fraction", "Real", ["1.5e3", "auto"], 'number | "auto"'],
  ["Again", "StringAndNumber", ["x"], '"x"'],
];

const XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  ${union("Size", "xs:nonNegativeInteger", "x", "y")}
  ${union("One", "xs:nonNegativeInteger", "1", "x")}
  ${union("Real", "xs:double", "auto", "none")}
  ${TYPES.map(
    ([name, base, values]) =>
      `<xs:simpleType name="${name}">${enumeration(base, ...values)}</xs:simpleType>`,
  ).join("")}
  <xs:simpleType name="OtherFacet">
    <xs:restriction base="Size"><xs:pattern value=".*"/></xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="Listed"><xs:list itemType="StringAndNumber"/></xs:simpleType>
  <xs:element name="r">
    <xs:complexType>
      <xs:sequence>
        ${[...TYPES.map(([name]) => name), "OtherFacet"]
          .map((name) => `<xs:element name="e${name}" type="${name}" minOccurs="0"/>`)
          .join("")}
      </xs:sequence>
      ${[...TYPES.map(([name]) => name), "OtherFacet", "Listed"]
        .map((name) => `<xs:attribute name="a${name}" type="${name}"/>`)
        .join("")}
    </xs:complexType>
  </xs:element>
</xs:schema>`;

/** The comment of a property in the generated code. */
const commentOf = (code: string, property: string): string =>
  new RegExp(String.raw`/\*\*((?:(?!\*/).)*)\*/\s*readonly ${property}\?`, "s").exec(code)?.[1] ??
  "";

describe("an enumeration of a union of numbers and strings", () => {
  let code: string;
  let parser: LoadedModule;

  beforeAll(async () => {
    const result = await generateTypesFromXsd("main.xsd", { adapter, load: () => XSD });
    expect(result.diagnostics).toEqual([]);
    ({ code } = result);
    const project = await createTestProject({ "model.ts": code });
    const { code: xml, diagnostics } = generate({
      files: [project.file("model.ts")],
      outFile: project.file("model.xml.ts"),
      compilerOptions: STRICT_OPTIONS,
    });
    expect(diagnostics).toEqual([]);
    await project.write("model.xml.ts", xml);
    expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
    parser = await project.load("model.xml.ts");
  });

  it.each(TYPES)("%s of %s keeps what it lists: %j", (name, _base, _values, type) => {
    expect(code).toContain(`export type ${name} = ${type};`);
  });

  it("keeps every string with another facet", () => {
    expect(code).toContain('export type OtherFacet = number | "x" | "y";');
  });

  it("has @xmlInteger only when there are numbers", () => {
    expect(commentOf(code, "aStringAndNumber")).toContain("@xmlInteger");
    expect(commentOf(code, "aShared")).toContain("@xmlInteger");
    expect(commentOf(code, "aOnlyString")).not.toContain("@xmlInteger");
    expect(commentOf(code, "aFraction")).not.toContain("@xmlInteger");
  });

  it.each([
    ["StringAndNumber", "x", "x", "x"],
    ["StringAndNumber", "1", 1, "1"],
    ["OnlyString", "x", "x", "x"],
    ["OnlyNumbers", "2", 2, "2"],
    // As a value of the type `One` itself is read.
    ["SharedAndString", "1", "1", "1"],
    ["SharedAndString", "01", 1, "1"],
    ["SharedAndString", "x", "x", "x"],
    ["Shared", "01", 1, "1"],
    ["Infinite", "INF", Number.POSITIVE_INFINITY, "INF"],
    ["Fraction", "auto", "auto", "auto"],
  ])("%s reads %j as %j, and writes it back", (name, text, value, written) => {
    const parse = parser.fn("parseR");
    const build = parser.fn("buildR");
    const attribute = parse(`<r a${name}="${text}"/>`, adapter);
    expect(attribute).toEqual({ kind: "r", [`a${name}`]: value });
    expect(build(attribute, adapter)).toBe(`<r a${name}="${written}"/>`);
    const element = parse(`<r><e${name}>${text}</e${name}></r>`, adapter);
    expect(element).toEqual({ kind: "r", [`e${name}`]: value });
    expect(build(element, adapter)).toBe(`<r><e${name}>${written}</e${name}></r>`);
  });

  it("reads a list of them", () => {
    expect(parser.fn("parseR")('<r aListed="1 x 1"/>', adapter)).toEqual({
      kind: "r",
      aListed: [1, "x", 1],
    });
  });

  it("rejects a string that is not listed", () => {
    expect(() => parser.fn("parseR")('<r aOnlyString="y"/>', adapter)).toThrow('got "y"');
  });
});

describe("the schema that is written back for such an enumeration", () => {
  /** The values that the written schema lists, by type. */
  const listed = new Map<string, readonly string[]>();

  beforeAll(async () => {
    const { code } = await generateTypesFromXsd("main.xsd", {
      adapter,
      load: () => XSD,
      roundTrip: true,
    });
    const project = await createTestProject({ "model.ts": code });
    const { documents, diagnostics } = generateXsdFromFiles({
      files: [project.file("model.ts")],
      adapter,
      compilerOptions: STRICT_OPTIONS,
    });
    expect(diagnostics).toEqual([]);
    const set = await loadSchemaSet("main.xsd", { adapter, load: () => documents[0]?.xml ?? "" });
    for (const [name] of TYPES) {
      const node = set.types.get(name)?.node;
      const derivation = node?.kind === "simpleType" ? node.derivation : undefined;
      const facets = derivation?.kind === "restriction" ? (derivation.facets ?? []) : undefined;
      listed.set(
        name,
        (facets ?? []).flatMap((facet) =>
          facet.kind === "enumeration" ? [String(facet.value)] : [],
        ),
      );
    }
  });

  it.each([
    ["OnlyString", ["x"]],
    ["Again", ["x"]],
    ["Shared", ["1"]],
    ["SharedAndString", ["1", "x"]],
  ])("%s lists its values, which the type has: %j", (name, values) => {
    expect(listed.get(name)).toEqual(values);
  });

  // A list of only "x" would make the valid value 1 invalid.
  it.each(["StringAndNumber", "OnlyNumbers", "Infinite", "Fraction"])(
    "%s has no list, since the type does not have all of its values",
    (name) => {
      expect(listed.get(name)).toEqual([]);
    },
  );
});

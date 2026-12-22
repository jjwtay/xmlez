/** The order of `xs:any` content among a type's elements: in the types, and in documents built from them. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd, type CodegenStyle } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject } from "./helpers.js";

const element = (name: string): string =>
  `<xs:element name="${name}" type="xs:string" minOccurs="0"/>`;
const [A, B, C] = [element("a"), element("b"), element("c")];
const ANY = `<xs:any namespace="##other" processContents="lax" minOccurs="0" maxOccurs="unbounded"/>`;

const sequence = (...particles: readonly string[]): string =>
  `<xs:sequence>${particles.join("")}</xs:sequence>`;
const choice = (...particles: readonly string[]): string =>
  `<xs:choice>${particles.join("")}</xs:choice>`;
const all = (...particles: readonly string[]): string => `<xs:all>${particles.join("")}</xs:all>`;

/** A root element `r` with the content; `extra` is for what the content refers to. */
const schemaOf = (content: string, extra = ""): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:t="urn:t" targetNamespace="urn:t" elementFormDefault="qualified">
    <xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element>${extra}
  </xs:schema>`;

const mixedSchemaOf = (content: string): string =>
  schemaOf(content).replace("<xs:complexType>", `<xs:complexType mixed="true">`);

const extending = (base: string, own: string): string =>
  schemaOf(
    `<xs:complexContent><xs:extension base="t:Base">${own}</xs:extension></xs:complexContent>`,
    `<xs:complexType name="Base">${base}</xs:complexType>`,
  );

const generateFrom = (xsd: string, style: CodegenStyle = "interface") =>
  generateTypesFromXsd("r.xsd", { adapter, load: () => xsd, style });

/** Reads documents given as names (`a x:p b`) and gives the names in the order they are written. */
async function written(
  xsd: string,
  documents: readonly string[],
  style?: CodegenStyle,
): Promise<readonly string[]> {
  const project = await createTestProject({ "r.ts": (await generateFrom(xsd, style)).code });
  const parser = generate({
    files: [project.file("r.ts")],
    outFile: project.file("r.xml.ts"),
    compilerOptions: STRICT_OPTIONS,
  });
  expect(parser.diagnostics).toEqual([]);
  await project.write("r.xml.ts", parser.code);
  const module = await project.load("r.xml.ts");
  return documents.map((names) => {
    const children = names.split(" ").map((name) => `<${name}/>`);
    const xml = `<r xmlns="urn:t" xmlns:x="urn:x">${children.join("")}</r>`;
    const built = String(module.fn("buildR")(module.fn("parseR")(xml, adapter), adapter));
    return Array.from(built.matchAll(/<(?:t:)?([\w:]+)[^>]*\/>/g), ([, name]) => name).join(" ");
  });
}

const warningsOf = async (xsd: string): Promise<readonly string[]> =>
  (await generateFrom(xsd)).diagnostics.map((diagnostic) => diagnostic.message);

describe("the order of a wildcard among elements", () => {
  it.each<[string, string, readonly string[]]>([
    ["before an element", schemaOf(sequence(ANY, A)), ["x:p a"]],
    ["between elements", schemaOf(sequence(A, ANY, B)), ["a x:p b"]],
    ["after the elements", schemaOf(sequence(A, B, ANY)), ["a b x:p"]],
    ["next to another wildcard", schemaOf(sequence(A, ANY, ANY, B)), ["a x:p x:q b"]],
    ["in nested sequences", schemaOf(sequence(sequence(A, ANY), sequence(B))), ["a x:p b"]],
    ["before a choice", schemaOf(sequence(ANY, choice(A, B))), ["x:p a", "x:p b"]],
    [
      "at the end of each branch of a choice",
      schemaOf(choice(sequence(A, ANY), sequence(B, ANY))),
      ["a x:p", "b x:p"],
    ],
    [
      "in a group",
      schemaOf(
        sequence(`<xs:group ref="t:G"/>`, C),
        `<xs:group name="G">${sequence(A, ANY)}</xs:group>`,
      ),
      ["a x:p c"],
    ],
    ["in a base type", extending(sequence(A, ANY), sequence(B)), ["a x:p b"]],
    ["in a base type and first", extending(sequence(A, ANY), sequence(ANY)), ["a x:p x:q"]],
    ["in an extension", extending(sequence(A), sequence(ANY, B)), ["a x:p b"]],
  ])("is kept without a warning: %s", async (_label, xsd, documents) => {
    expect(await warningsOf(xsd)).toEqual([]);
    expect(await written(xsd, documents)).toEqual(documents);
  });

  it.each<CodegenStyle>(["type", "class"])("is kept with style %s", async (style) => {
    expect(await written(schemaOf(sequence(A, ANY, B)), ["a x:p b"], style)).toEqual(["a x:p b"]);
  });

  it.each<CodegenStyle>(["interface", "type", "class"])(
    "is kept with style %s when a base type and its extension both have one",
    async (style) => {
      const anyAttribute = `<xs:anyAttribute namespace="##other"/>`;
      const xsd = extending(sequence(A, ANY) + anyAttribute, sequence(ANY, B) + anyAttribute);
      expect(await written(xsd, ["a x:p b"], style)).toEqual(["a x:p b"]);
    },
  );

  it("does not matter in xs:all, which gives no warning", async () => {
    expect(await warningsOf(schemaOf(all(A, ANY, B)))).toEqual([]);
    expect(await warningsOf(schemaOf(all(ANY, A, B, ANY)))).toEqual([]);
    expect(await warningsOf(extending(all(A, ANY), all(B, ANY)))).toEqual([]);
  });

  it("is last in mixed content, whose elements and text are one property", async () => {
    expect(await warningsOf(mixedSchemaOf(sequence(A, ANY)))).toEqual([]);
    expect(await written(mixedSchemaOf(sequence(A, ANY)), ["a x:p"])).toEqual(["a x:p"]);
    expect(await warningsOf(mixedSchemaOf(sequence(A, ANY, B)))).toEqual([
      'element "r": the order of an xs:any and the elements that can follow it is not kept: "b"',
    ]);
  });
});

describe("a warning when an element that can follow a wildcard is written before it", () => {
  it.each<[string, string, string]>([
    ["two wildcards", schemaOf(sequence(A, ANY, B, ANY)), '"b"'],
    ["several elements", schemaOf(sequence(ANY, A, choice(B, C), ANY)), '"a", "b", "c"'],
    ["an element twice", schemaOf(sequence(A, ANY, A)), '"a"'],
    [
      "a wildcard in another branch",
      schemaOf(choice(sequence(A, ANY, B), sequence(C, ANY))),
      '"b"',
    ],
    ["a wildcard first in one branch", schemaOf(choice(sequence(ANY, A), sequence(B, ANY))), '"a"'],
    ["a base type's wildcard", extending(sequence(A, ANY), sequence(B, ANY)), '"b"'],
    ["an element of the base type", extending(sequence(A, ANY, B), sequence(C, ANY)), '"b", "c"'],
    [
      "a repeated choice",
      schemaOf(
        sequence(ANY, choice(A, B).replace("<xs:choice>", `<xs:choice maxOccurs="9">`), ANY),
      ),
      '"a", "b"',
    ],
  ])("is given for %s", async (_label, xsd, names) => {
    expect(await warningsOf(xsd)).toEqual([
      `element "r": the order of an xs:any and the elements that can follow it is not kept: ${names}`,
    ]);
  });

  it("still writes every element", async () => {
    expect(await written(schemaOf(sequence(A, ANY, B, ANY)), ["a x:p b x:q"])).toEqual([
      "a b x:p x:q",
    ]);
  });
});

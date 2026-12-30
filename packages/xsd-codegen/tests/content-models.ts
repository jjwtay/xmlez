/** Small schemas for one content model, and the order in which documents of it are written back. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE } from "@xmlez/xsd";
import { expect } from "vitest";

import { generateTypesFromXsd, type CodegenOptions } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject, type LoadedModule } from "./helpers.js";

export const element = (name: string): string =>
  `<xs:element name="${name}" type="xs:string" minOccurs="0"/>`;
export const [A, B, C] = [element("a"), element("b"), element("c")];
export const ANY = `<xs:any namespace="##other" processContents="lax" minOccurs="0" maxOccurs="unbounded"/>`;

export const sequence = (...particles: readonly string[]): string =>
  `<xs:sequence>${particles.join("")}</xs:sequence>`;
export const choice = (...particles: readonly string[]): string =>
  `<xs:choice>${particles.join("")}</xs:choice>`;
export const all = (...particles: readonly string[]): string =>
  `<xs:all>${particles.join("")}</xs:all>`;

/** A root element `r` with the content; `extra` is for what the content refers to. */
export const schemaOf = (content: string, extra = ""): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:t="urn:t" targetNamespace="urn:t" elementFormDefault="qualified">
    <xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element>${extra}
  </xs:schema>`;

export const mixedSchemaOf = (content: string): string =>
  schemaOf(content).replace("<xs:complexType>", `<xs:complexType mixed="true">`);

export const extending = (base: string, own: string): string =>
  schemaOf(
    `<xs:complexContent><xs:extension base="t:Base">${own}</xs:extension></xs:complexContent>`,
    `<xs:complexType name="Base">${base}</xs:complexType>`,
  );

export const generateFrom = (xsd: string, options: CodegenOptions = {}) =>
  generateTypesFromXsd("r.xsd", { ...options, adapter, load: () => xsd });

/** The generated parser and builder for a schema. */
export async function moduleOf(xsd: string, options?: CodegenOptions): Promise<LoadedModule> {
  const project = await createTestProject({ "r.ts": (await generateFrom(xsd, options)).code });
  const parser = generate({
    files: [project.file("r.ts")],
    outFile: project.file("r.xml.ts"),
    compilerOptions: STRICT_OPTIONS,
  });
  expect(parser.diagnostics).toEqual([]);
  await project.write("r.xml.ts", parser.code);
  expect(project.typeErrors(["r.ts", "r.xml.ts"])).toEqual([]);
  return project.load("r.xml.ts");
}

/** Reads documents given as names (`a x:p b`) and gives the names in the order they are written. */
export async function written(
  xsd: string,
  documents: readonly string[],
  options?: CodegenOptions,
): Promise<readonly string[]> {
  const module = await moduleOf(xsd, options);
  return documents.map((names) => {
    const children = names.split(" ").map((name) => `<${name}/>`);
    const xml = `<r xmlns="urn:t" xmlns:x="urn:x">${children.join("")}</r>`;
    const built = String(module.fn("buildR")(module.fn("parseR")(xml, adapter), adapter));
    return Array.from(built.matchAll(/<(?:t:)?([\w:]+)[^>]*\/>/g), ([, name]) => name).join(" ");
  });
}

export const warningsOf = async (
  xsd: string,
  options?: CodegenOptions,
): Promise<readonly string[]> =>
  (await generateFrom(xsd, options)).diagnostics.map((diagnostic) => diagnostic.message);

/** The documentation of an element is kept, wherever its declaration is used. */

import { describe, expect, it } from "vitest";

import { XSD_NAMESPACE } from "@xmlez/xsd";

import { generateFrom } from "./content-models.js";

const doc = (text: string): string =>
  `<xs:annotation><xs:documentation>${text}</xs:documentation></xs:annotation>`;

/** The element `r` with the given content, beside other components. */
const schema = (content: string, others: string): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:t="urn:t" targetNamespace="urn:t" elementFormDefault="qualified">
    <xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element>${others}
  </xs:schema>`;

const codeOf = async (xsd: string): Promise<string> => (await generateFrom(xsd)).code;

/** The comment right before a line that starts with the given text. */
function commentBefore(code: string, start: string): string {
  const lines = code.split("\n");
  const end = lines.findIndex((line) => line.trim().startsWith(start));
  expect(end, `no line starts with ${start}`).toBeGreaterThan(0);
  let first = end;
  while (/^\s*(?:\/\*\*|\*)/.test(lines[first - 1] ?? "")) {
    first -= 1;
  }
  return lines.slice(first, end).join("\n");
}

describe("a reference to a global element", () => {
  const global = `<xs:element name="title" type="xs:string">${doc("Of the element.")}</xs:element>`;

  it("has the documentation of the element", async () => {
    const code = await codeOf(
      schema('<xs:sequence><xs:element ref="t:title"/></xs:sequence>', global),
    );
    expect(commentBefore(code, "readonly title")).toContain("Of the element.");
  });

  it("has its own documentation when there is one", async () => {
    const reference = `<xs:element ref="t:title">${doc("Of the reference.")}</xs:element>`;
    const code = await codeOf(schema(`<xs:sequence>${reference}</xs:sequence>`, global));
    const comment = commentBefore(code, "readonly title");
    expect(comment).toContain("Of the reference.");
    expect(comment).not.toContain("Of the element.");
  });
});

/** Two elements in any order, of which `a` has the given type. */
const repeated = (type: string): string =>
  `<xs:choice maxOccurs="unbounded">
    <xs:element name="a" type="${type}">${doc("About a.")}</xs:element>
    <xs:element name="b" type="xs:string">${doc("About b.")}</xs:element>
  </xs:choice>`;

describe("the type of a member of a union", () => {
  it("has the documentation of the element", async () => {
    const code = await codeOf(schema(repeated("xs:string"), ""));
    expect(commentBefore(code, "export interface RA ")).toContain("About a.");
    expect(commentBefore(code, "export interface RB ")).toContain("About b.");
  });

  it("has it for each type that xsi:type can give the element", async () => {
    const types = `<xs:complexType name="Base"><xs:attribute name="x"/></xs:complexType>
      <xs:complexType name="More"><xs:complexContent><xs:extension base="t:Base">
        <xs:attribute name="y"/>
      </xs:extension></xs:complexContent></xs:complexType>`;
    const code = await codeOf(schema(repeated("t:Base"), types));
    expect(commentBefore(code, "export interface RA ")).toContain("About a.");
    expect(commentBefore(code, "export interface RAMore ")).toContain("About a.");
  });
});

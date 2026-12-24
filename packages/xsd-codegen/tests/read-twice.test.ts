/** The types and the schema that are written for a file that is read twice. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject } from "./helpers.js";

const schema = (content: string, namespace = "urn:a"): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:a="urn:a" targetNamespace="${namespace}">${content}</xs:schema>`;

/** `T`, which extends `B`. */
const BASE = `<xs:complexType name="B"><xs:attribute name="b"/></xs:complexType>
  <xs:complexType name="T"><xs:complexContent><xs:extension base="a:B">
    <xs:attribute name="x"/>
  </xs:extension></xs:complexContent></xs:complexType>`;

const redefined = (how: "extension" | "restriction", attributes: string): string =>
  `<xs:redefine schemaLocation="base.xsd">
    <xs:complexType name="T"><xs:complexContent><xs:${how} base="a:T">${attributes}</xs:${how}></xs:complexContent></xs:complexType>
  </xs:redefine>`;

/** An element with a child `i`, for which a `B` is expected. */
const ROOT = `<xs:element name="g"><xs:complexType><xs:sequence>
  <xs:element name="i" type="a:B"/>
</xs:sequence></xs:complexType></xs:element>`;

const CASES = {
  extension: {
    redefinition: redefined("extension", '<xs:attribute name="y"/>'),
    attributes: 'xsi:type="a:T" b="1" x="2" y="3"',
    value: { b: "1", x: "2", y: "3" },
  },
  restriction: {
    redefinition: redefined("restriction", '<xs:attribute name="x" use="required"/>'),
    attributes: 'xsi:type="a:T" b="1" x="2"',
    value: { b: "1", x: "2" },
  },
};

const ORDERS = [
  ["base.xsd", "r.xsd"],
  ["r.xsd", "base.xsd"],
];

describe.each(Object.entries(CASES))(
  "a type that is redefined with a(n) %s",
  (_how, { redefinition, attributes, value }) => {
    const typesOf = async (order: readonly string[], roundTrip = false): Promise<string> => {
      const imports = order.map(
        (location) => `<xs:import namespace="urn:a" schemaLocation="${location}"/>`,
      );
      const documents: Readonly<Record<string, string>> = {
        "main.xsd": schema(`${imports.join("")}${ROOT}`, "urn:main"),
        "base.xsd": schema(BASE),
        "r.xsd": schema(redefinition),
      };
      const { code, diagnostics } = await generateTypesFromXsd("main.xsd", {
        adapter,
        roundTrip,
        load: (location) => documents[location] ?? "",
      });
      expect(diagnostics).toEqual([]);
      return code;
    };

    it.each(ORDERS)("is read with all of its attributes: %s, %s", async (...order) => {
      const project = await createTestProject({ "model.ts": await typesOf(order) });
      const { code, diagnostics } = generate({
        files: [project.file("model.ts")],
        outFile: project.file("model.xml.ts"),
        compilerOptions: STRICT_OPTIONS,
      });
      expect(diagnostics).toEqual([]);
      await project.write("model.xml.ts", code);
      expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
      const parser = await project.load("model.xml.ts");
      const xml = `<m:g xmlns:m="urn:main" xmlns:a="urn:a" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><i ${attributes}/></m:g>`;
      expect(parser.fn("parseG")(xml, adapter)).toMatchObject({ i: value });
    });

    it.each(ORDERS)("is written back once with roundTrip: %s, %s", async (...order) => {
      const project = await createTestProject({ "model.ts": await typesOf(order, true) });
      const { documents, diagnostics } = generateXsdFromFiles({
        files: [project.file("model.ts")],
        adapter,
        compilerOptions: STRICT_OPTIONS,
      });
      expect(diagnostics).toEqual([]);
      const written = documents.map((document) => document.xml).join("\n");
      for (const name of ["B", "T", "TOriginal"]) {
        expect(written.split(`<xs:complexType name="${name}"`)).toHaveLength(2);
      }
    });
  },
);

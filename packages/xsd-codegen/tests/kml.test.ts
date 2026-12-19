import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd, type CodegenResult } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject } from "./helpers.js";

/** The OGC KML 2.2 schema, shared with the xsd package's tests. */
const KML_XSD_URL = new URL("../../xsd/tests/fixtures/ogckml22.xsd", import.meta.url);
const KML_LOCATION = "https://schemas.opengis.net/kml/2.2.0/ogckml22.xsd";

const KML_XML = `<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Trip</name>
    <Placemark id="p1">
      <name>Start</name>
      <visibility>1</visibility>
      <Point><coordinates>-122.08,37.42,0</coordinates></Point>
    </Placemark>
    <Folder><name>Empty</name></Folder>
  </Document>
</kml>`;

/** Generates from the KML schema; its imports (Atom and xAL) are not available. */
async function generateKml(): Promise<CodegenResult> {
  const xsd = await readFile(KML_XSD_URL, "utf8");
  return generateTypesFromXsd(KML_LOCATION, {
    adapter: fastXmlParserAdapter,
    load: (location) => {
      if (location !== KML_LOCATION) {
        throw new Error("offline");
      }
      return xsd;
    },
  });
}

describe("the OGC KML 2.2 schema", () => {
  it("only reports the unavailable imports and the elements they declare", async () => {
    const { diagnostics } = await generateKml();
    expect(diagnostics.slice(0, 2)).toEqual([
      {
        severity: "warning",
        location: KML_LOCATION,
        message:
          'Could not load "https://schemas.opengis.net/kml/2.2.0/atom-author-link.xsd": offline',
      },
      {
        severity: "warning",
        location: KML_LOCATION,
        message: 'Could not load "http://docs.oasis-open.org/election/external/xAL.xsd": offline',
      },
    ]);
    const rest = new Set(diagnostics.slice(2).map((diagnostic) => diagnostic.message));
    expect(rest).toEqual(
      new Set([
        'complexType "AbstractFeatureType": element "atom:author" could not be resolved and is omitted',
        'complexType "AbstractFeatureType": element "atom:link" could not be resolved and is omitted',
        'complexType "AbstractFeatureType": element "xal:AddressDetails" could not be resolved and is omitted',
        // <Update> is a repeated choice of <Create>, <Delete> and <Change>.
        'complexType "UpdateType": the order of elements in a repeated choice is not kept',
      ]),
    );
  });

  it("declares elements, types and substitution groups", async () => {
    const { code } = await generateKml();
    expect(code).toContain(`/**
 * <kml> is the root element.
 *
 * @xmlRoot kml
 * @xmlNamespace http://www.opengis.net/kml/2.2 kml
 */
export interface Kml extends KmlType {`);
    expect(code).toContain(
      'export type AltitudeModeEnumType = "clampToGround" | "relativeToGround" | "absolute";',
    );
    expect(code).toMatch(/export interface Placemark extends PlacemarkType \{/);
    expect(code).toMatch(/export interface PlacemarkType extends AbstractFeatureType \{/);
    expect(code).toContain(`export interface PlacemarkType extends AbstractFeatureType {
  readonly AbstractGeometryGroup?: MultiGeometry | Point | LineString | LinearRing | Polygon | Model;
}`);
  });

  it("produces types that xml-docs turns into a working parser", async () => {
    const { code } = await generateKml();
    const project = await createTestProject({ "kml.ts": code });
    const parser = generate({
      files: [project.file("kml.ts")],
      outFile: project.file("kml.xml.ts"),
      compilerOptions: STRICT_OPTIONS,
    });
    expect(parser.diagnostics).toEqual([]);
    await project.write("kml.xml.ts", parser.code);
    expect(project.typeErrors(["kml.ts", "kml.xml.ts"])).toEqual([]);

    const module = await project.load("kml.xml.ts");
    const kml = module.fn("parseKml")(KML_XML, fastXmlParserAdapter);
    expect(kml).toEqual({
      kind: "kml",
      AbstractFeatureGroup: {
        kind: "Document",
        name: "Trip",
        AbstractFeatureGroup: [
          {
            kind: "Placemark",
            id: "p1",
            name: "Start",
            visibility: true,
            AbstractGeometryGroup: { kind: "Point", coordinates: "-122.08,37.42,0" },
          },
          { kind: "Folder", name: "Empty" },
        ],
      },
    });
    const xml = module.fn("buildKml")(kml, fastXmlParserAdapter);
    expect(module.fn("parseKml")(xml, fastXmlParserAdapter)).toEqual(kml);
  }, 60_000);
});

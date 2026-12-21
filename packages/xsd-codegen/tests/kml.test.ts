import { readFile } from "node:fs/promises";

import { DOMParser as XmldomParser, onErrorStopParsing } from "@xmldom/xmldom";
import { createDomParserAdapter } from "@xmlez/adapter-domparser";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd, type CodegenResult } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject } from "./helpers.js";

/** The OGC KML 2.2 schema, shared with the xsd package's tests. */
const KML_XSD_URL = new URL("../../xsd/tests/fixtures/ogckml22.xsd", import.meta.url);
const KML_LOCATION = "https://schemas.opengis.net/kml/2.2.0/ogckml22.xsd";
/** The Atom subset KML imports, from https://schemas.opengis.net/kml/2.2.0/atom-author-link.xsd */
const ATOM_XSD_URL = new URL("fixtures/atom-author-link.xsd", import.meta.url);
const ATOM_LOCATION = "https://schemas.opengis.net/kml/2.2.0/atom-author-link.xsd";

const KML_XML = `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:atom="http://www.w3.org/2005/Atom">
  <Document>
    <name>Trip</name>
    <atom:author><atom:name>Ada</atom:name></atom:author>
    <Placemark id="p1">
      <name>Start</name>
      <visibility>1</visibility>
      <Point><coordinates>-122.08,37.42,0</coordinates></Point>
    </Placemark>
    <Folder><name>Empty</name></Folder>
  </Document>
</kml>`;

/** xmldom configured to stop on recoverable errors too, as browsers do. */
class StrictDomParser extends XmldomParser {
  constructor() {
    super({ onError: onErrorStopParsing });
  }
}

/** A namespace-aware adapter: it rejects a prefix that has no declaration. */
const domAdapter = createDomParserAdapter({ DOMParser: StrictDomParser });

/** Generates from the KML schema and the Atom schema it imports; xAL is not available. */
async function generateKml(): Promise<CodegenResult> {
  const files = new Map([
    [KML_LOCATION, await readFile(KML_XSD_URL, "utf8")],
    [ATOM_LOCATION, await readFile(ATOM_XSD_URL, "utf8")],
  ]);
  return generateTypesFromXsd(KML_LOCATION, {
    adapter: fastXmlParserAdapter,
    load: (location) => {
      const xsd = files.get(location);
      if (xsd === undefined) {
        throw new Error("offline");
      }
      return xsd;
    },
  });
}

describe("the OGC KML 2.2 schema", () => {
  it("only reports the unavailable import and its element", async () => {
    const { diagnostics } = await generateKml();
    expect(diagnostics.slice(0, 1)).toEqual([
      {
        severity: "warning",
        location: KML_LOCATION,
        message: 'Could not load "http://docs.oasis-open.org/election/external/xAL.xsd": offline',
      },
    ]);
    const rest = new Set(diagnostics.slice(1).map((diagnostic) => diagnostic.message));
    expect(rest).toEqual(
      new Set([
        'complexType "AbstractFeatureType": element "xal:AddressDetails" could not be resolved and is omitted',
      ]),
    );
  });

  it("tags the Atom elements inside KML types with their namespace", async () => {
    const { code } = await generateKml();
    expect(code).toContain(`  /** @xmlNamespace http://www.w3.org/2005/Atom atom */
  readonly author?: AtomPersonConstruct;`);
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
        // An Atom person is a repeated choice of <name>, <uri> and <email>.
        author: { items: [{ kind: "name", value: "Ada" }] },
        AbstractFeatureGroup: [
          {
            kind: "Placemark",
            id: "p1",
            name: "Start",
            visibility: true,
            // <coordinates> is a space-separated list of tuples.
            AbstractGeometryGroup: { kind: "Point", coordinates: ["-122.08,37.42,0"] },
          },
          { kind: "Folder", name: "Empty" },
        ],
      },
    });
    const xml = module.fn("buildKml")(kml, fastXmlParserAdapter);
    expect(module.fn("parseKml")(xml, fastXmlParserAdapter)).toEqual(kml);
  }, 60_000);

  // No KML 2.2 type has a catch-all for attributes, so nothing else carries declarations along.
  it.each([
    ["<kml>", ` xmlns:my="urn:my"`, ""],
    ["<ExtendedData>", "", ` xmlns:my="urn:my"`],
  ])(
    "builds other-namespace content of <ExtendedData> with its declaration, made on %s",
    async (_where, onRoot, onExtendedData) => {
      const { code } = await generateKml();
      const project = await createTestProject({ "kml.ts": code });
      const parser = generate({
        files: [project.file("kml.ts")],
        outFile: project.file("kml.xml.ts"),
        compilerOptions: STRICT_OPTIONS,
      });
      await project.write("kml.xml.ts", parser.code);
      const module = await project.load("kml.xml.ts");

      const kml = module.fn("parseKml")(
        `<kml xmlns="http://www.opengis.net/kml/2.2"${onRoot}><Placemark>` +
          `<ExtendedData${onExtendedData}><my:foo>1</my:foo></ExtendedData>` +
          `</Placemark></kml>`,
        domAdapter,
      );
      const xml = module.fn("buildKml")(kml, domAdapter);
      expect(xml).toContain(
        `<kml:ExtendedData><my:foo xmlns:my="urn:my">1</my:foo></kml:ExtendedData>`,
      );
      // The namespace-aware adapter would reject an undeclared prefix.
      expect(module.fn("parseKml")(xml, domAdapter)).toEqual(kml);
    },
    60_000,
  );
});

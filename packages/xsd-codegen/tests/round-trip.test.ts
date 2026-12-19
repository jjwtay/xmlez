import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel, generateFromProgram } from "@xmlez/xml-docs";
import { generateXsd, loadSchemaSet, type GeneratedSchema, type SchemaSet } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypes } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

const KML_LOCATION = "https://schemas.opengis.net/kml/2.2.0/ogckml22.xsd";
const ATOM_LOCATION = "https://schemas.opengis.net/kml/2.2.0/atom-author-link.xsd";
const KML_XSD_URL = new URL("../../xsd/tests/fixtures/ogckml22.xsd", import.meta.url);
const ATOM_XSD_URL = new URL("fixtures/atom-author-link.xsd", import.meta.url);

/** Loads schema documents from memory; others (xAL) are offline. */
function loadFrom(location: string, files: ReadonlyMap<string, string>): Promise<SchemaSet> {
  return loadSchemaSet(location, {
    adapter: fastXmlParserAdapter,
    load: (path) => {
      const xsd = files.get(path);
      if (xsd === undefined) {
        throw new Error("offline");
      }
      return xsd;
    },
  });
}

async function loadKml(): Promise<SchemaSet> {
  return loadFrom(
    KML_LOCATION,
    new Map([
      [KML_LOCATION, await readFile(KML_XSD_URL, "utf8")],
      [ATOM_LOCATION, await readFile(ATOM_XSD_URL, "utf8")],
    ]),
  );
}

/** Loads generated documents, placed where the originals were. */
function loadGenerated(documents: readonly GeneratedSchema[]): Promise<SchemaSet> {
  const files = new Map(
    documents.map((document) => [new URL(document.location, KML_LOCATION).href, document.xml]),
  );
  return loadFrom(new URL(documents[0]?.location ?? "", KML_LOCATION).href, files);
}

describe.each(["interface", "type", "class"] as const)("KML through %s declarations", (style) => {
  it("comes back as the same schema", async () => {
    const original = await loadKml();
    const { code } = generateTypes(original, { style, roundTrip: true });
    const project = await createTestProject({ "kml.ts": code });
    const { model, diagnostics } = project.withProgram(["kml.ts"], (program) =>
      extractModel(program),
    );
    expect(diagnostics).toEqual([]);
    const result = generateXsd(model, { adapter: fastXmlParserAdapter });
    expect(result.diagnostics).toEqual([]);
    expect(result.documents.map((document) => document.location)).toEqual([
      "ogckml22.xsd",
      "atom-author-link.xsd",
    ]);
    const regenerated = await loadGenerated(result.documents);
    expect(regenerated.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(
      original.diagnostics.map((diagnostic) => diagnostic.message),
    );
    expect(components(regenerated)).toEqual(components(original));
  });

  it("still type-checks and generates a parser", async () => {
    const { code } = generateTypes(await loadKml(), { style, roundTrip: true });
    const project = await createTestProject({ "kml.ts": code });
    expect(project.typeErrors(["kml.ts"])).toEqual([]);
    const parser = project.withProgram(["kml.ts"], (program) =>
      generateFromProgram(program, { outFile: project.file("kml.xml.ts") }),
    );
    expect(parser.diagnostics).toEqual([]);
  });
});

import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel, generateFromProgram } from "@xmlez/xml-docs";
import { generateXsd, loadSchemaSet, type GeneratedSchema, type SchemaSet } from "@xmlez/xsd";
import { createGenerator } from "ts-json-schema-generator";
import { describe, expect, it } from "vitest";

import { generateTypes } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

/** A published schema, with the fixtures standing in for each document it loads. */
interface PublishedSchema {
  readonly name: string;
  /** Where each document was downloaded from, and its fixture. The first is loaded. */
  readonly documents: readonly (readonly [location: string, fixture: URL])[];
}

const fixture = (name: string): URL => new URL(`fixtures/${name}`, import.meta.url);

const SCHEMAS: readonly PublishedSchema[] = [
  {
    name: "OGC KML 2.2",
    documents: [
      [
        "https://schemas.opengis.net/kml/2.2.0/ogckml22.xsd",
        new URL("../../xsd/tests/fixtures/ogckml22.xsd", import.meta.url),
      ],
      [
        "https://schemas.opengis.net/kml/2.2.0/atom-author-link.xsd",
        fixture("atom-author-link.xsd"),
      ],
    ],
  },
  {
    name: "GPX 1.0",
    documents: [["https://www.topografix.com/GPX/1/0/gpx.xsd", fixture("gpx-1.0.xsd")]],
  },
  {
    name: "GPX 1.1",
    documents: [["https://www.topografix.com/GPX/1/1/gpx.xsd", fixture("gpx.xsd")]],
  },
  {
    name: "Maven POM 4.0.0",
    documents: [["https://maven.apache.org/xsd/maven-4.0.0.xsd", fixture("maven-4.0.0.xsd")]],
  },
  {
    name: "Sitemaps 0.9",
    documents: [
      ["https://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd", fixture("sitemap.xsd")],
    ],
  },
  {
    name: "W3C XML Signature",
    documents: [
      [
        "https://www.w3.org/TR/xmldsig-core/xmldsig-core-schema.xsd",
        fixture("xmldsig-core-schema.xsd"),
      ],
    ],
  },
  {
    name: "W3C xml: attributes",
    documents: [["https://www.w3.org/2001/xml.xsd", fixture("xml.xsd")]],
  },
];

/** Loads schema documents from memory; any other location is offline. */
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

async function loadOriginal(schema: PublishedSchema): Promise<SchemaSet> {
  const files = new Map<string, string>();
  for (const [location, url] of schema.documents) {
    files.set(location, await readFile(url, "utf8"));
  }
  return loadFrom(schema.documents[0]?.[0] ?? "", files);
}

/** Loads generated documents, placed where the originals were. */
function loadGenerated(
  schema: PublishedSchema,
  documents: readonly GeneratedSchema[],
): Promise<SchemaSet> {
  const base = schema.documents[0]?.[0] ?? "";
  const files = new Map(
    documents.map((document) => [new URL(document.location, base).href, document.xml]),
  );
  return loadFrom(new URL(documents[0]?.location ?? "", base).href, files);
}

const basename = (location: string): string => location.slice(location.lastIndexOf("/") + 1);

describe.each(SCHEMAS)("$name", (schema) => {
  it("loads without errors", async () => {
    const original = await loadOriginal(schema);
    expect(original.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual(
      [],
    );
  });

  describe.each(["interface", "type", "class"] as const)("through %s declarations", (style) => {
    it("gives ts-json-schema-generator a JSON Schema", async () => {
      const { code } = generateTypes(await loadOriginal(schema), { style, roundTrip: true });
      // Every pattern is a valid ECMAScript regular expression, in Unicode mode too.
      for (const [, pattern = ""] of code.matchAll(/@pattern (.*?)(?: \*\/)?$/gm)) {
        expect(() => new RegExp(pattern, "u")).not.toThrow();
      }
      const project = await createTestProject({ "model.ts": code });
      const json = createGenerator({
        path: project.file("model.ts"),
        type: "*",
        skipTypeCheck: true,
      }).createSchema("*");
      expect(json.definitions).toBeDefined();
    });

    it("comes back as the same schema", async () => {
      const original = await loadOriginal(schema);
      const { code } = generateTypes(original, { style, roundTrip: true });
      const project = await createTestProject({ "model.ts": code });
      const { model, diagnostics } = project.withProgram(["model.ts"], (program) =>
        extractModel(program),
      );
      expect(diagnostics).toEqual([]);
      const result = generateXsd(model, { adapter: fastXmlParserAdapter });
      expect(result.diagnostics).toEqual([]);
      expect(result.documents.map((document) => document.location)).toEqual(
        schema.documents.map(([location]) => basename(location)),
      );
      const regenerated = await loadGenerated(schema, result.documents);
      expect(regenerated.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(
        original.diagnostics.map((diagnostic) => diagnostic.message),
      );
      expect(components(regenerated)).toEqual(components(original));
    });

    it("type-checks and generates a parser", async () => {
      const original = await loadOriginal(schema);
      const { code } = generateTypes(original, { style, roundTrip: true });
      const project = await createTestProject({ "model.ts": code });
      expect(project.typeErrors(["model.ts"])).toEqual([]);
      const parser = project.withProgram(["model.ts"], (program) =>
        generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
      );
      if (original.elements.size === 0) {
        // Only attributes (xml.xsd): there is no document to parse.
        expect(parser.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
          "No @xmlRoot types found",
        ]);
        return;
      }
      expect(parser.diagnostics).toEqual([]);
      const parserProject = await createTestProject({
        "model.ts": code,
        "model.xml.ts": parser.code,
      });
      expect(parserProject.typeErrors(["model.xml.ts"])).toEqual([]);
    });
  });
});

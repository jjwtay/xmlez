/** Generates the parser of a published schema in `fixtures/schemas`, and reads its documents. */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import type { XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { expect } from "vitest";

import { generateTypesFromXsd, type CodegenOptions } from "@xmlez/xsd-codegen";

import { canonicalDocument, type CanonicalOptions } from "./canonical.js";
import { STRICT_OPTIONS, createTestProject, type LoadedModule } from "./helpers.js";

const SCHEMAS_URL = new URL("fixtures/schemas/", import.meta.url);

/** Generating the parser of a large schema takes about a minute, and longer on a busy computer. */
export const GENERATE_TIMEOUT = 600_000;

/** Documents that schemas refer to by URL, and their copies. */
const COPIES: Readonly<Record<string, string>> = {
  "http://www.w3.org/2001/xml.xsd": "../xml.xsd",
  "http://www.musicxml.org/xsd/xml.xsd": "musicxml/xml.xsd",
  "http://www.musicxml.org/xsd/xlink.xsd": "musicxml/xlink.xsd",
};

export interface PublishedParser {
  readonly module: LoadedModule;
  /** The warnings of xsd-codegen, without their locations. */
  readonly warnings: readonly string[];
}

function readFixture(name: string): Promise<string> {
  return readFile(new URL(name, SCHEMAS_URL), "utf8");
}

/** Generates and loads a parser; it has to compile, without errors from either generator. */
export async function generateParser(
  schema: string,
  options: CodegenOptions = {},
): Promise<PublishedParser> {
  const { code, diagnostics } = await generateTypesFromXsd(
    fileURLToPath(new URL(schema, SCHEMAS_URL)),
    {
      ...options,
      adapter,
      load: (location) => {
        const copy = COPIES[location];
        if (copy === undefined && /^https?:/.test(location)) {
          throw new Error(`${location} has no copy`);
        }
        return copy === undefined ? readFile(location, "utf8") : readFixture(copy);
      },
    },
  );
  const messages = diagnostics.map(({ message }) => message);
  expect(messages.filter((message) => message.startsWith("Could not load"))).toEqual([]);

  const project = await createTestProject({ "model.ts": code });
  const parser = generate({
    files: [project.file("model.ts")],
    outFile: project.file("model.xml.ts"),
    compilerOptions: STRICT_OPTIONS,
  });
  expect(parser.diagnostics).toEqual([]);
  await project.write("model.xml.ts", parser.code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  return { module: await project.load("model.xml.ts"), warnings: messages };
}

/**
 * Reads a document, writes it, and expects the same document and value.
 *
 * @returns What the parser reported, as `reason name`, each one once.
 */
export async function expectRoundTrip(
  { module }: PublishedParser,
  root: string,
  file: string,
  options: CanonicalOptions = {},
): Promise<readonly string[]> {
  const xml = await readFixture(file);
  const parse = module.fn(`parse${root}`);
  const build = module.fn(`build${root}`);
  const reports = new Set<string>();
  const value = parse(xml, adapter, {
    onReport: ({ reason, name }: XmlReadReport) => reports.add(`${reason} ${name ?? ""}`),
  });
  const written = String(build(value, adapter));
  expect(canonicalDocument(written, options)).toEqual(canonicalDocument(xml, options));
  expect(parse(written, adapter)).toEqual(value);
  return [...reports].toSorted();
}

/** Reads a document that has to be rejected, and returns the error. */
export async function rejection(
  { module }: PublishedParser,
  root: string,
  file: string,
): Promise<unknown> {
  const xml = await readFixture(file);
  try {
    module.fn(`parse${root}`)(xml, adapter);
  } catch (error) {
    return error;
  }
  return undefined;
}

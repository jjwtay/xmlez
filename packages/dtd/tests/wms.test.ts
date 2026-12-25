/** The DTDs of WMS before 1.3.0, from the DTD to a parser that reads OGC's examples. */

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { XmlElement, XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { saxAdapter } from "@xmlez/adapter-sax";
import { generate } from "@xmlez/xml-docs";
import { generateTypesFromXsd } from "@xmlez/xsd-codegen";
import { describe, expect, it } from "vitest";

import { dtdToXsd } from "@xmlez/dtd";

const FIXTURES = new URL("fixtures/wms/", import.meta.url);
const TEMP_ROOT: string = path.join(path.dirname(fileURLToPath(import.meta.url)), ".tmp");

const readFixture = (name: string): Promise<string> => readFile(new URL(name, FIXTURES), "utf8");

type AnyFunction = (...args: readonly unknown[]) => unknown;

const isFunction = (value: unknown): value is AnyFunction => typeof value === "function";

async function generateFrom(version: string) {
  const { documents, diagnostics } = await dtdToXsd(`capabilities_${version}.dtd`, {
    load: readFixture,
  });
  const types = await generateTypesFromXsd(documents[0]?.location ?? "", {
    adapter: fastXmlParserAdapter,
    load: (location) => documents.find((each) => each.location === location)?.xml ?? "",
  });
  await mkdir(TEMP_ROOT, { recursive: true });
  const dir = await mkdtemp(path.join(TEMP_ROOT, "project-"));
  const typesFile = path.join(dir, "wms.ts");
  await writeFile(typesFile, types.code);
  const parserFile = path.join(dir, "wms.xml.ts");
  const parser = generate({ files: [typesFile], outFile: parserFile });
  await writeFile(parserFile, parser.code);
  const module: Record<string, unknown> = { ...(await import(pathToFileURL(parserFile).href)) };
  const { parseWMTMSCapabilities: parse, buildWMTMSCapabilities: build } = module;
  if (!isFunction(parse) || !isFunction(build)) {
    throw new Error("The parser has no functions for WMT_MS_Capabilities");
  }
  return {
    parse,
    build,
    types: types.code,
    warnings: diagnostics.map(({ message }) => message),
    generatorMessages: [...types.diagnostics, ...parser.diagnostics].map(({ message }) => message),
  };
}

/** Names, attributes and text in order, without white space around text and `xmlns`. */
function content(xml: string): readonly string[] {
  const lines: string[] = [];
  const visit = (nodes: readonly XmlElement[], at: string): void => {
    for (const node of nodes) {
      const attributes = node[":@"] ?? {};
      for (const [name, value] of Object.entries(node)) {
        if (name === "#text") {
          const text = String(value).replaceAll(/\s+/g, " ").trim();
          lines.push(...(text === "" ? [] : [`${at} ${text}`]));
        } else if (name !== ":@" && Array.isArray(value)) {
          const found = Object.entries(attributes).filter(([key]) => !key.startsWith("@_xmlns"));
          lines.push(`${at}/${name} ${JSON.stringify(found.toSorted())}`);
          visit(value, `${at}/${name}`);
        }
      }
    }
  };
  visit(saxAdapter.parse(xml), "");
  return lines;
}

const VENDOR =
  "Element VendorSpecificCapabilities is used, but not declared: it can have any content";

describe.each([
  // fastXmlParserAdapter rejects this one: its DOCTYPE has an <!ATTLIST> with a list of values.
  { version: "1_0_0", adapters: { saxAdapter }, unknown: ["SGI"] },
  { version: "1_1_0", adapters: { saxAdapter, fastXmlParserAdapter }, unknown: [] },
  { version: "1_1_1", adapters: { saxAdapter, fastXmlParserAdapter }, unknown: [] },
])("WMS $version", ({ version, adapters, unknown }) => {
  it("gives a parser that reads and writes OGC's example", { timeout: 60_000 }, async () => {
    const generated = await generateFrom(version);
    expect(generated.warnings).toEqual([VENDOR]);
    expect(generated.generatorMessages).toEqual([]);
    expect(generated.types).toContain("export interface WMTMSCapabilities");

    const xml = await readFixture(`capabilities_${version}.xml`);
    for (const adapter of Object.values(adapters)) {
      const reports: (string | undefined)[] = [];
      const value = generated.parse(xml, adapter, {
        onReport: ({ name }: XmlReadReport) => reports.push(name),
      });
      expect(reports).toEqual(unknown);
      const written = String(generated.build(value, adapter));
      expect(content(written)).toEqual(
        content(xml).filter((line) => !unknown.some((name) => line.includes(`/${name} `))),
      );
    }
  });
});

it("keeps the descriptions of the DTD in the types", { timeout: 60_000 }, async () => {
  expect((await generateFrom("1_1_1")).types).toContain(
    "The Title is for informative display to a human.",
  );
});

import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";

import {
  XmlDataError,
  createElement,
  createText,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
  type XmlElement,
  type XmlReadReport,
} from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { beforeAll, describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject, type LoadedModule } from "./helpers.js";

/** The OGC KML 2.2 schema, shared with the xsd package's tests. */
const KML_XSD_URL = new URL("../../xsd/tests/fixtures/ogckml22.xsd", import.meta.url);
const KML_LOCATION = "https://schemas.opengis.net/kml/2.2.0/ogckml22.xsd";
const ATOM_XSD_URL = new URL("fixtures/atom-author-link.xsd", import.meta.url);
const ATOM_LOCATION = "https://schemas.opengis.net/kml/2.2.0/atom-author-link.xsd";

/** KML files from other projects; see the README beside them. */
const FILES_URL = new URL("fixtures/kml/", import.meta.url);
const INVALID_URL = new URL("fixtures/kml/invalid/", import.meta.url);

function kmlFiles(directory: URL): string[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".kml"))
    .toSorted();
}

/**
 * Elements whose children a file writes in another order than the schema's
 * sequence. They are written back in the schema's order, so their children
 * are compared by name instead of by position.
 */
const OUT_OF_ORDER: Readonly<Record<string, readonly string[]>> = {
  "libkml-schemadata.kml": ["Placemark"],
  "togeojson-linestring.kml": ["LookAt"],
  "togeojson-networklink.kml": ["Link"],
};

/** Why each file in `invalid/` is rejected. */
const INVALID: Readonly<Record<string, { readonly path: string; readonly reason: string }>> = {
  "libkml-all-arrays.kml": {
    path: "/kml/Folder/Folder[12]/Style[0]/ListStyle/maxSnippetLines",
    reason: 'expected a number, got ""',
  },
  "togeojson-twopoints.kml": {
    path: "/kml",
    reason:
      "expected at most one of <Document>, <Folder>, <Placemark>, <NetworkLink>, <GroundOverlay>, <ScreenOverlay>, <PhotoOverlay>, found 2",
  },
};

type Scope = Readonly<Record<string, string>>;

/** An element without what does not matter: prefixes, attribute order, formatting. */
interface Canonical {
  /** In Clark notation: `{namespace}local`. */
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly content: readonly (Canonical | string)[];
}

function clarkName(name: string, scope: Scope, isAttribute: boolean): string {
  const colon = name.indexOf(":");
  const prefix = colon === -1 ? "" : name.slice(0, colon);
  // An attribute without a prefix is in no namespace.
  const namespace = isAttribute && prefix === "" ? undefined : scope[prefix];
  const local = name.slice(colon + 1);
  return namespace === undefined || namespace === "" ? local : `{${namespace}}${local}`;
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/**
 * A value as it is written back: `1` and `0` are the booleans `true` and
 * `false`, and a number is written without an exponent. Other text is kept,
 * with its whitespace collapsed (coordinates are often spread over lines).
 */
function canonicalText(text: string): string {
  const collapsed = text.trim().replaceAll(/\s+/g, " ");
  if (collapsed === "true") {
    return "1";
  }
  if (collapsed === "false") {
    return "0";
  }
  return NUMBER.test(collapsed) ? String(Number(collapsed)) : collapsed;
}

/** Namespace declarations are resolved, comments are gone (the adapter drops them), and whitespace between elements is dropped. */
function canonical(
  element: XmlElement,
  unordered: readonly string[],
  parent: Scope = {},
): Canonical {
  const scope: Record<string, string> = { ...parent };
  const entries = Object.entries(getAttributes(element));
  for (const [name, value] of entries) {
    if (name === "xmlns") {
      scope[""] = value;
    } else if (name.startsWith("xmlns:")) {
      scope[name.slice("xmlns:".length)] = value;
    }
  }
  const attributes: Record<string, string> = {};
  for (const [name, value] of entries.toSorted(([a], [b]) => a.localeCompare(b))) {
    if (name !== "xmlns" && !name.startsWith("xmlns:")) {
      attributes[clarkName(name, scope, true)] = value;
    }
  }
  const children = getChildren(element);
  const hasElements = children.some((child) => !isXmlText(child));
  const content: (Canonical | string)[] = [];
  for (const child of children) {
    if (!isXmlText(child)) {
      content.push(canonical(child, unordered, scope));
    } else if (child["#text"].trim() !== "") {
      content.push(hasElements ? child["#text"] : canonicalText(child["#text"]));
    }
  }
  const name = clarkName(getTagName(element), scope, false);
  const local = name.slice(name.indexOf("}") + 1);
  return {
    name,
    attributes,
    content: unordered.includes(local)
      ? content.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b)))
      : content,
  };
}

function nameOf(node: Canonical | string): string {
  return typeof node === "string" ? "" : node.name;
}

function canonicalDocument(xml: string, unordered: readonly string[] = []): Canonical {
  return canonical(adapter.parse(xml)[0], unordered);
}

describe("canonical form", () => {
  it("ignores prefixes, attribute order, formatting and comments", () => {
    expect(
      canonicalDocument(`<k:a xmlns:k="urn:k" y="2" x="1">
        <!-- note -->
        <k:b>  one
          two </k:b>
      </k:a>`),
    ).toEqual(canonicalDocument(`<a xmlns="urn:k" x="1" y="2"><b>one two</b></a>`));
  });

  it("reads booleans and numbers as values", () => {
    expect(canonicalDocument("<a><b>1</b><c>2.5e-3</c><d>1.50</d></a>")).toEqual(
      canonicalDocument("<a><b>true</b><c>0.0025</c><d>1.5</d></a>"),
    );
  });

  it("tells apart names, namespaces, attributes, text and order", () => {
    const base = canonicalDocument(`<a xmlns="urn:k" x="1"><b>t</b><c/></a>`);
    for (const other of [
      `<z xmlns="urn:k" x="1"><b>t</b><c/></z>`,
      `<a xmlns="urn:other" x="1"><b>t</b><c/></a>`,
      `<a xmlns="urn:k" x="2"><b>t</b><c/></a>`,
      `<a xmlns="urn:k" x="1"><b>u</b><c/></a>`,
      `<a xmlns="urn:k" x="1"><c/><b>t</b></a>`,
      `<a xmlns="urn:k" x="1"><b>t</b></a>`,
    ]) {
      expect(canonicalDocument(other)).not.toEqual(base);
    }
  });

  it("compares the children of listed elements by name", () => {
    expect(canonicalDocument("<a><c/><b>1</b></a>", ["a"])).toEqual(
      canonicalDocument("<a><b>1</b><c/></a>", ["a"]),
    );
  });
});

/** An element with an unknown element, attribute or text. */
const ADDITIONS: readonly ((element: XmlElement) => XmlElement)[] = [
  (element) =>
    createElement(getTagName(element), getAttributes(element), [
      createElement("added", {}, [createElement("inner", {}, [])]),
      ...getChildren(element),
    ]),
  (element) =>
    createElement(
      getTagName(element),
      { ...getAttributes(element), added: "1" },
      getChildren(element),
    ),
  (element) =>
    createElement(getTagName(element), getAttributes(element), [
      ...getChildren(element),
      createText("added"),
    ]),
];

function countElements(element: XmlElement): number {
  return getChildren(element).reduce(
    (count, child) => (isXmlText(child) ? count : count + countElements(child)),
    1,
  );
}

/** A copy in which the element at a position, in document order, is changed. */
function changedAt(
  root: XmlElement,
  position: number,
  change: (element: XmlElement) => XmlElement,
): XmlElement {
  let next = 0;
  const copy = (element: XmlElement): XmlElement => {
    const changes = next++ === position;
    const result = createElement(
      getTagName(element),
      getAttributes(element),
      getChildren(element).map((child) => (isXmlText(child) ? child : copy(child))),
    );
    return changes ? change(result) : result;
  };
  return copy(root);
}

/** Changes that make most elements unreadable. */
const DAMAGES: readonly ((element: XmlElement) => XmlElement)[] = [
  (element) => createElement(getTagName(element), getAttributes(element), [createText("damaged")]),
  (element) => createElement(getTagName(element), getAttributes(element), []),
  (element) =>
    createElement(getTagName(element), getAttributes(element), [
      ...getChildren(element),
      ...getChildren(element),
    ]),
];

/** The result, or `undefined` for a document that does not match the types. */
function resultOf(read: () => unknown): unknown {
  try {
    return read();
  } catch (error) {
    expect(error).toBeInstanceOf(XmlDataError);
    return undefined;
  }
}

/** What the parser reports for a document, which it must read the same without a callback. */
function reportsOf(
  kmlModule: LoadedModule,
  document: XmlElement,
): readonly XmlReadReport[] | "kept" | "rejected" {
  const reports: XmlReadReport[] = [];
  const tree = { ...adapter, parse: () => [document] };
  try {
    const kml = kmlModule.fn("parseKml")("", tree, {
      onReport: (report: XmlReadReport) => reports.push(report),
    });
    // As text, which is much faster to compare than the values.
    const json = JSON.stringify(kml);
    expect(JSON.stringify(kmlModule.fn("parseKml")("", tree)) === json).toBe(true);
    return reports.length === 0 && json.includes("added") ? "kept" : reports;
  } catch (error) {
    expect(error).toBeInstanceOf(XmlDataError);
    return "rejected";
  }
}

describe("KML files from other projects", () => {
  let kmlModule: LoadedModule;

  beforeAll(async () => {
    const schemas = new Map([
      [KML_LOCATION, await readFile(KML_XSD_URL, "utf8")],
      [ATOM_LOCATION, await readFile(ATOM_XSD_URL, "utf8")],
    ]);
    const { code } = await generateTypesFromXsd(KML_LOCATION, {
      adapter,
      // xAL, which KML also imports, is not available: its one element is omitted.
      load: (location) => {
        const xsd = schemas.get(location);
        if (xsd === undefined) {
          throw new Error("offline");
        }
        return xsd;
      },
    });
    const project = await createTestProject({ "kml.ts": code });
    const parser = generate({
      files: [project.file("kml.ts")],
      outFile: project.file("kml.xml.ts"),
      compilerOptions: STRICT_OPTIONS,
    });
    expect(parser.diagnostics).toEqual([]);
    await project.write("kml.xml.ts", parser.code);
    kmlModule = await project.load("kml.xml.ts");
  }, 60_000);

  it("has files to read", () => {
    expect(kmlFiles(FILES_URL).length).toBeGreaterThanOrEqual(10);
    expect(kmlFiles(INVALID_URL)).toEqual(Object.keys(INVALID).toSorted());
  });

  describe.each(kmlFiles(FILES_URL))("%s", (name) => {
    it("is written back with everything it said", async () => {
      const xml = await readFile(new URL(name, FILES_URL), "utf8");
      const kml = kmlModule.fn("parseKml")(xml, adapter);
      const written = String(kmlModule.fn("buildKml")(kml, adapter));
      const unordered = OUT_OF_ORDER[name] ?? [];
      expect(canonicalDocument(written, unordered)).toEqual(canonicalDocument(xml, unordered));
    });

    it("reads what it wrote as the same value", async () => {
      const xml = await readFile(new URL(name, FILES_URL), "utf8");
      const kml = kmlModule.fn("parseKml")(xml, adapter);
      const written = String(kmlModule.fn("buildKml")(kml, adapter));
      expect(kmlModule.fn("parseKml")(written, adapter)).toEqual(kml);
      // Writing is stable: a second round trip changes nothing.
      expect(kmlModule.fn("buildKml")(kmlModule.fn("parseKml")(written, adapter), adapter)).toBe(
        written,
      );
    });

    it("reports what is added to it, unless it is kept or rejected", async () => {
      const [root] = adapter.parse(await readFile(new URL(name, FILES_URL), "utf8"));
      expect(reportsOf(kmlModule, root)).toEqual([]);

      // Places spread over the document, so that a large one does not take long.
      const count = countElements(root);
      const step = Math.max(1, Math.floor(count / (count > 1000 ? 10 : 25)));
      let reported = 0;
      for (let position = 0; position < count; position += step) {
        for (const addition of ADDITIONS) {
          const result = reportsOf(kmlModule, changedAt(root, position, addition));
          if (typeof result !== "string") {
            expect(result).toHaveLength(1);
            reported += 1;
          }
        }
      }
      expect(reported).toBeGreaterThan(0);
    });
  });

  it.each(kmlFiles(FILES_URL).filter((name) => name.startsWith("togeojson")))(
    "reads what it can of %s when it is damaged",
    async (name) => {
      const parseKml = kmlModule.fn("parseKml");
      const [root] = adapter.parse(await readFile(new URL(name, FILES_URL), "utf8"));
      let damaged = 0;
      for (let position = 1; position < countElements(root); position += 1) {
        for (const damage of DAMAGES) {
          const tree = { ...adapter, parse: () => [changedAt(root, position, damage)] };
          const strict = resultOf(() => parseKml("", tree));
          const reports: XmlReadReport[] = [];
          const onReport = (report: XmlReadReport): number => reports.push(report);
          const kml = parseKml("", tree, { errors: "report", onReport });
          if (strict === undefined) {
            damaged += 1;
            expect(reports.some(({ error }) => error instanceof XmlDataError)).toBe(true);
          } else {
            expect(JSON.stringify(kml) === JSON.stringify(strict)).toBe(true);
          }
          // The result fits the types: it is written, and read without the option.
          const again = parseKml(kmlModule.fn("buildKml")(kml, adapter), adapter);
          expect(JSON.stringify(again) === JSON.stringify(kml)).toBe(true);
        }
      }
      expect(damaged).toBeGreaterThan(0);
    },
  );

  it.each(kmlFiles(INVALID_URL))("rejects invalid/%s, naming the place", async (name) => {
    const xml = await readFile(new URL(name, INVALID_URL), "utf8");
    let thrown: unknown;
    try {
      kmlModule.fn("parseKml")(xml, adapter);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(XmlDataError);
    expect(thrown).toMatchObject(INVALID[name] ?? {});
  });
});

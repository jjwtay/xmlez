import { DOMParser as XmldomParser, onErrorStopParsing } from "@xmldom/xmldom";
import { XmlDataError } from "@xmlez/adapter";
import { createDomParserAdapter } from "@xmlez/adapter-domparser";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { generateFromProgram, type GenerateResult } from "@xmlez/xml-docs";

import { createTestProject, type LoadedModule, type TestProject } from "./helpers.js";

/** xmldom configured to stop on recoverable errors too, as browsers do. */
class StrictDomParser extends XmldomParser {
  constructor() {
    super({ onError: onErrorStopParsing });
  }
}

/** A namespace-aware adapter: it rejects a prefix that has no declaration. */
const domAdapter = createDomParserAdapter({ DOMParser: StrictDomParser });

/** Generates `out.xml.ts` from `model.ts`, writes it, and loads it. */
async function generateModel(
  source: string,
): Promise<{ project: TestProject; result: GenerateResult; generated: LoadedModule }> {
  const project = await createTestProject({ "model.ts": source });
  const result = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("out.xml.ts") }),
  );
  expect(result.diagnostics).toEqual([]);
  await project.write("out.xml.ts", result.code);
  return { project, result, generated: await project.load("out.xml.ts") };
}

async function diagnose(source: string): Promise<readonly string[]> {
  const project = await createTestProject({ "model.ts": source });
  return project
    .withProgram(["model.ts"], (program) =>
      generateFromProgram(program, { outFile: project.file("out.xml.ts") }),
    )
    .diagnostics.map((diagnostic) => diagnostic.message);
}

const CATALOG = `
/**
 * @xmlRoot catalog
 * @xmlNamespace urn:example:catalog c
 */
export interface Catalog {
  /** @xmlAttribute */
  version: string;
  /** @xmlElement item */
  items: Item[];
  /** @xmlAnyAttribute */
  extra?: Record<string, string>;
}

/** @xmlNamespace urn:example:catalog c */
export interface Item {
  /** @xmlAttribute */
  sku: string;
  /** @xmlText */
  name: string;
}
`;

describe("@xmlNamespace", () => {
  it.each([
    [
      "the declared prefix",
      `<c:catalog xmlns:c="urn:example:catalog" version="1"><c:item sku="a">A</c:item></c:catalog>`,
    ],
    [
      "another prefix",
      `<x:catalog xmlns:x="urn:example:catalog" version="1"><x:item sku="a">A</x:item></x:catalog>`,
    ],
    [
      "a default namespace",
      `<catalog xmlns="urn:example:catalog" version="1"><item sku="a">A</item></catalog>`,
    ],
    [
      "a prefix declared on the child",
      `<c:catalog xmlns:c="urn:example:catalog" version="1"><d:item xmlns:d="urn:example:catalog" sku="a">A</d:item></c:catalog>`,
    ],
  ])("matches elements by namespace using %s", async (_label, xml) => {
    const parseCatalog = (await generateModel(CATALOG)).generated.fn("parseCatalog");
    expect(parseCatalog(xml, adapter)).toMatchObject({
      version: "1",
      items: [{ sku: "a", name: "A" }],
    });
  });

  it("ignores elements with the same local name in another namespace", async () => {
    const parseCatalog = (await generateModel(CATALOG)).generated.fn("parseCatalog");
    expect(
      parseCatalog(
        `<c:catalog xmlns:c="urn:example:catalog" xmlns:o="urn:other" version="1"><o:item sku="x">X</o:item><item sku="y">Y</item></c:catalog>`,
        adapter,
      ),
    ).toMatchObject({ items: [] });
  });

  it("rejects a root element in the wrong namespace", async () => {
    const parseCatalog = (await generateModel(CATALOG)).generated.fn("parseCatalog");
    expect(() => parseCatalog(`<catalog version="1"/>`, adapter)).toThrow(
      "/: expected root <{urn:example:catalog}catalog>, got <catalog>",
    );
  });

  it("throws an XmlDataError with the path and the reason", async () => {
    const parseCatalog = (await generateModel(CATALOG)).generated.fn("parseCatalog");
    let thrown: unknown;
    try {
      parseCatalog(`<catalog version="1"/>`, adapter);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(XmlDataError);
    expect(thrown).toMatchObject({
      name: "XmlDataError",
      path: "/",
      reason: "expected root <{urn:example:catalog}catalog>, got <catalog>",
    });
  });

  it("declares the namespace on the root when building", async () => {
    const buildCatalog = (await generateModel(CATALOG)).generated.fn("buildCatalog");
    expect(buildCatalog({ version: "1", items: [{ sku: "a", name: "A" }] }, adapter)).toBe(
      `<c:catalog xmlns:c="urn:example:catalog" version="1"><c:item sku="a">A</c:item></c:catalog>`,
    );
  });

  it("type-checks under strict compiler options", async () => {
    const { project } = await generateModel(CATALOG);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
  });
});

describe("@xmlAnyAttribute", () => {
  it("collects attributes that no property declares, including namespace declarations", async () => {
    const parseCatalog = (await generateModel(CATALOG)).generated.fn("parseCatalog");
    expect(
      parseCatalog(
        `<c:catalog xmlns:c="urn:example:catalog" xmlns:t="urn:t" version="1" t:note="hi"/>`,
        adapter,
      ),
    ).toEqual({
      version: "1",
      items: [],
      extra: { "xmlns:c": "urn:example:catalog", "xmlns:t": "urn:t", "t:note": "hi" },
    });
  });

  it("writes them after the declared attributes", async () => {
    const buildCatalog = (await generateModel(CATALOG)).generated.fn("buildCatalog");
    expect(
      buildCatalog(
        { version: "1", items: [], extra: { "t:note": "hi", "xmlns:t": "urn:t" } },
        adapter,
      ),
    ).toBe(`<c:catalog xmlns:c="urn:example:catalog" version="1" t:note="hi" xmlns:t="urn:t"/>`);
  });
});

const DOCUMENT = `
import type { XmlNode } from "@xmlez/adapter";

/** @xmlRoot doc */
export interface Doc {
  blocks: (Para | Heading)[];
}

/** @xmlRoot single */
export interface Single {
  only?: Para | Heading;
}

export interface Para {
  /** @xmlKind */
  kind: "p";
  /** @xmlAny */
  content: XmlNode[];
}

export interface Heading {
  /** @xmlKind */
  kind: "h";
  /** @xmlAttribute */
  level: number | "auto";
  /** @xmlText */
  text: string;
}
`;

const DOC_XML = `<doc><h level="1">Title</h><p>Hello <b>bold</b> text</p><h level="auto">Next</h></doc>`;

const DOC_VALUE = {
  blocks: [
    { kind: "h", level: 1, text: "Title" },
    {
      kind: "p",
      content: [{ "#text": "Hello " }, { b: [{ "#text": "bold" }] }, { "#text": " text" }],
    },
    { kind: "h", level: "auto", text: "Next" },
  ],
};

describe("union children with @xmlKind", () => {
  it("reads children of several types in document order", async () => {
    const parseDoc = (await generateModel(DOCUMENT)).generated.fn("parseDoc");
    expect(parseDoc(DOC_XML, adapter)).toEqual(DOC_VALUE);
  });

  it("writes them back in order", async () => {
    const buildDoc = (await generateModel(DOCUMENT)).generated.fn("buildDoc");
    expect(buildDoc(DOC_VALUE, adapter)).toBe(DOC_XML);
  });

  it("reads an optional single union child", async () => {
    const parseSingle = (await generateModel(DOCUMENT)).generated.fn("parseSingle");
    expect(parseSingle(`<single><h level="2">T</h></single>`, adapter)).toEqual({
      only: { kind: "h", level: 2, text: "T" },
    });
    expect(parseSingle(`<single/>`, adapter)).toEqual({});
    expect(() => parseSingle(`<single><p/><h level="1">T</h></single>`, adapter)).toThrow(
      "/single: expected at most one of <p>, <h>, found 2",
    );
  });

  it("type-checks under strict compiler options", async () => {
    const { project } = await generateModel(DOCUMENT);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
  });
});

const INTERSECTIONS = `
export type Base = {
  /** @xmlAttribute */
  id?: string;
};

export type Circle = Base & {
  /** @xmlKind */
  kind: "circle";
  /** @xmlAttribute */
  r: number;
};

export type Square = Base & {
  /** @xmlKind */
  kind: "square";
  /** @xmlAttribute */
  side: number;
};

/** @xmlRoot drawing */
export type Drawing = {
  frame: Square;
  shapes: (Circle | Square)[];
};
`;

describe("intersection types", () => {
  it("are object types, as properties and as union members", async () => {
    const { project, generated } = await generateModel(INTERSECTIONS);
    const xml = `<drawing><frame id="f" side="10"/><circle r="1"/><square id="s" side="2"/></drawing>`;
    const drawing = generated.fn("parseDrawing")(xml, adapter);
    expect(drawing).toEqual({
      // `kind` is required by the type, so it is set wherever the type is read.
      frame: { kind: "square", id: "f", side: 10 },
      shapes: [
        { kind: "circle", r: 1 },
        { kind: "square", id: "s", side: 2 },
      ],
    });
    expect(generated.fn("buildDrawing")(drawing, adapter)).toBe(xml);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
  });
});

const MIXED_NAMESPACES = `
import type { XmlNode } from "@xmlez/adapter";

/** Declares unqualified children, as XSD does with elementFormDefault="unqualified". */
export interface LibraryType {
  book?: Book[];
}

export interface Book {
  title: string;
  /** @xmlNamespace http://www.w3.org/2005/Atom atom */
  author?: Person;
}

/** @xmlNamespace http://www.w3.org/2005/Atom atom */
export interface Person {
  name: string;
}

/**
 * @xmlRoot library
 * @xmlNamespace urn:lib lib
 */
export interface Library extends LibraryType {
  /** @xmlAttribute */
  name?: string;
  /** @xmlNamespace */
  note?: string;
  catalog?: string;
  items?: (Entry | Plain)[];
}

/** @xmlNamespace urn:lib lib */
export interface Entry {
  /** @xmlKind */
  kind: "entry";
  /** @xmlText */
  text: string;
}

export interface Plain {
  /** @xmlKind */
  kind: "plain";
  /** @xmlAny */
  content?: XmlNode[];
}
`;

const MIXED_XML =
  `<lib:library xmlns:lib="urn:lib" xmlns:atom="http://www.w3.org/2005/Atom">` +
  `<lib:catalog>c</lib:catalog>` +
  `<note>n</note>` +
  `<lib:entry>e</lib:entry>` +
  `<lib:plain/>` +
  `<book><title>Dune</title><atom:author><atom:name>Herbert</atom:name></atom:author></book>` +
  `</lib:library>`;

describe("namespaces per element", () => {
  it("reads each element in the namespace of the type that declares it, or its own", async () => {
    const { project, generated } = await generateModel(MIXED_NAMESPACES);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const library = generated.fn("parseLibrary")(MIXED_XML, adapter);
    expect(library).toEqual({
      catalog: "c",
      note: "n",
      // Plain has no @xmlNamespace, so its element takes the field's: <lib:plain>.
      items: [{ kind: "entry", text: "e" }, { kind: "plain" }],
      book: [{ title: "Dune", author: { name: "Herbert" } }],
    });
  });

  it("does not match an element in another namespace", async () => {
    const { generated } = await generateModel(MIXED_NAMESPACES);
    const library = generated.fn("parseLibrary")(
      `<lib:library xmlns:lib="urn:lib"><lib:book><title>T</title></lib:book><lib:note>n</lib:note><plain/></lib:library>`,
      adapter,
    );
    expect(library).toEqual({});
  });

  it("writes each element with its namespace's prefix and declares them all on the root", async () => {
    const { generated } = await generateModel(MIXED_NAMESPACES);
    const xml = generated.fn("buildLibrary")(
      {
        name: "City",
        note: "n",
        items: [{ kind: "entry", text: "e" }],
        book: [{ title: "Dune", author: { name: "Herbert" } }],
      },
      adapter,
    );
    expect(xml).toBe(
      `<lib:library xmlns:lib="urn:lib" xmlns:atom="http://www.w3.org/2005/Atom" name="City">` +
        // <book> comes from LibraryType, which Library extends: inherited content first.
        `<book><title>Dune</title><atom:author><atom:name>Herbert</atom:name></atom:author></book>` +
        `<note>n</note>` +
        `<lib:entry>e</lib:entry>` +
        `</lib:library>`,
    );
  });

  it("allows the same local name in different namespaces", async () => {
    const { generated } = await generateModel(`
/**
 * @xmlRoot entry
 * @xmlNamespace urn:lib lib
 */
export interface Entry {
  title: string;
  /**
   * @xmlElement title
   * @xmlNamespace http://www.w3.org/2005/Atom atom
   */
  atomTitle: string;
}`);
    expect(
      generated.fn("parseEntry")(
        `<entry xmlns="urn:lib" xmlns:a="http://www.w3.org/2005/Atom"><a:title>A</a:title><title>L</title></entry>`,
        adapter,
      ),
    ).toEqual({ title: "L", atomTitle: "A" });
  });
});

const SAME_NAMES = `
/**
 * @xmlRoot camera
 * @xmlNamespace urn:kml kml
 */
export interface Camera {
  modes: (Mode | GxMode | Tour)[];
}

/** @xmlNamespace urn:kml kml */
export interface Mode {
  /** @xmlKind */
  kind: "altitudeMode";
  /** @xmlText */
  value: "absolute" | "clampToGround";
}

/** @xmlNamespace urn:gx gx */
export interface GxMode {
  /** @xmlKind altitudeMode */
  kind: "gx:altitudeMode";
  /** @xmlText */
  value: "clampToSeaFloor";
}

/** @xmlNamespace urn:gx gx */
export interface Tour {
  /** @xmlKind Tour */
  kind: "a tour";
  /** @xmlAttribute */
  id?: string;
}
`;

const SAME_NAMES_XML =
  `<kml:camera xmlns:kml="urn:kml" xmlns:gx="urn:gx">` +
  `<gx:altitudeMode>clampToSeaFloor</gx:altitudeMode>` +
  `<kml:altitudeMode>absolute</kml:altitudeMode>` +
  `<gx:Tour id="t"/>` +
  `</kml:camera>`;

describe("@xmlKind with an element name", () => {
  it("reads same-named elements of different namespaces as different kinds", async () => {
    const { project, generated } = await generateModel(SAME_NAMES);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    expect(generated.fn("parseCamera")(SAME_NAMES_XML, adapter)).toEqual({
      modes: [
        { kind: "gx:altitudeMode", value: "clampToSeaFloor" },
        { kind: "altitudeMode", value: "absolute" },
        { kind: "a tour", id: "t" },
      ],
    });
  });

  it("writes each kind back as its own element", async () => {
    const { generated } = await generateModel(SAME_NAMES);
    const camera = generated.fn("parseCamera")(SAME_NAMES_XML, adapter);
    expect(generated.fn("buildCamera")(camera, adapter)).toBe(SAME_NAMES_XML);
  });

  it("tells same-named elements apart when at most one is expected", async () => {
    const { generated } = await generateModel(
      SAME_NAMES.replace("modes: (Mode | GxMode | Tour)[]", "mode?: Mode | GxMode | Tour"),
    );
    const parseCamera = generated.fn("parseCamera");
    expect(() => parseCamera(SAME_NAMES_XML, adapter)).toThrow(
      "/camera: expected at most one of <{urn:kml}altitudeMode>, <{urn:gx}altitudeMode>, <Tour>, found 3",
    );
  });

  it("reports members that share a kind, whatever their namespaces", async () => {
    const messages = await diagnose(
      SAME_NAMES.replace(
        '/** @xmlKind altitudeMode */\n  kind: "gx:altitudeMode";',
        '/** @xmlKind */\n  kind: "altitudeMode";',
      ),
    );
    expect(messages).toEqual([`Union members share the @xmlKind "altitudeMode"`]);
  });

  it("reports members that share an element name", async () => {
    const messages = await diagnose(
      SAME_NAMES.replace(
        "@xmlNamespace urn:gx gx */\nexport interface GxMode",
        "@xmlNamespace urn:kml kml */\nexport interface GxMode",
      ),
    );
    expect(messages).toEqual([`Union members share the element name "altitudeMode"`]);
  });

  it("reports an invalid element name", async () => {
    const messages = await diagnose(SAME_NAMES.replace("@xmlKind Tour", "@xmlKind 1 tour"));
    expect(messages).toEqual([`Invalid XML name "1 tour"`]);
  });
});

const MIXED_CONTENT = `
export interface Bold {
  /** @xmlKind */
  kind: "b";
  /** @xmlText */
  text: string;
}

export interface Link {
  /** @xmlKind */
  kind: "a";
  /** @xmlAttribute */
  href: string;
  /** @xmlText */
  text: string;
}

/** @xmlRoot p */
export interface Para {
  /** @xmlAttribute */
  id?: string;
  content?: (string | Bold | Link)[];
}
`;

const PARA_XML = `<p id="1">Hello <b>bold</b> and <a href="x">link</a>.</p>`;

const ABSENT = { emptyScalars: "absent" };

const PREFER_SOURCE = `
import type { XmlNode } from "@xmlez/adapter";

/**
 * @xmlRoot view
 * @xmlNamespace urn:kml kml
 */
export interface View {
  mode?: Mode | GxMode;
  shape?: Dot | Line;
  single?: number;
  /** @xmlAny */
  rest?: XmlNode[];
}

/**
 * @xmlRoot strict
 * @xmlNamespace urn:kml kml
 */
export interface StrictView {
  mode: Mode | GxMode;
}

/**
 * @xmlRoot views
 * @xmlNamespace urn:kml kml
 */
export interface Views {
  modes: (Mode | GxMode)[];
}

/** @xmlNamespace urn:kml kml */
export interface Mode {
  /** @xmlKind */
  kind: "mode";
  /** @xmlText */
  value: "ground" | "absolute";
}

/** @xmlNamespace urn:gx gx */
export interface GxMode {
  /** @xmlKind mode */
  kind: "gx:mode";
  /** @xmlText */
  value: "sea";
}

export interface Dot {
  /** @xmlKind */
  kind: "dot";
  /** @xmlText */
  value: string;
}

export interface Line {
  /** @xmlKind */
  kind: "line";
}
`;

function viewXml(content: string, root = "view", uri = "urn:kml"): string {
  return `<${root} xmlns="${uri}" xmlns:gx="urn:gx">${content}</${root}>`;
}

describe("preferElements", () => {
  const KML_MODE = { preferElements: ["{urn:kml}mode"] };
  const GX_MODE = { preferElements: ["{urn:gx}mode"] };
  const BOTH = `<mode>ground</mode><gx:mode>sea</gx:mode>`;
  const TOO_MANY = "expected at most one of <{urn:kml}mode>, <{urn:gx}mode>, found";

  it("is an error by default", async () => {
    const { project, generated } = await generateModel(PREFER_SOURCE);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const parseView = generated.fn("parseView");
    for (const options of [undefined, {}, { preferElements: [] }]) {
      expect(() => parseView(viewXml(BOTH), adapter, options)).toThrow(`/view: ${TOO_MANY} 2`);
    }
  });

  it("keeps the listed element, in either order, and leaves the other out", async () => {
    const { generated } = await generateModel(PREFER_SOURCE);
    const parseView = generated.fn("parseView");
    const kml = { mode: { kind: "mode", value: "ground" } };
    const gx = { mode: { kind: "gx:mode", value: "sea" } };
    const reversed = `<gx:mode>sea</gx:mode><mode>ground</mode>`;
    expect(parseView(viewXml(BOTH), adapter, KML_MODE)).toEqual(kml);
    expect(parseView(viewXml(reversed), adapter, KML_MODE)).toEqual(kml);
    expect(parseView(viewXml(BOTH), adapter, GX_MODE)).toEqual(gx);
    expect(generated.fn("parseStrictView")(viewXml(BOTH, "strict"), adapter, KML_MODE)).toEqual(
      kml,
    );
  });

  it("reads one element as without the option, listed or not", async () => {
    const parseView = (await generateModel(PREFER_SOURCE)).generated.fn("parseView");
    expect(parseView(viewXml(`<gx:mode>sea</gx:mode>`), adapter, KML_MODE)).toEqual({
      mode: { kind: "gx:mode", value: "sea" },
    });
    expect(parseView(viewXml(""), adapter, KML_MODE)).toEqual({});
  });

  it("finds the listed element under an aliased namespace", async () => {
    const parseView = (await generateModel(PREFER_SOURCE)).generated.fn("parseView");
    expect(
      parseView(viewXml(BOTH, "view", "urn:old"), adapter, {
        ...KML_MODE,
        namespaceAliases: { "urn:old": "urn:kml" },
      }),
    ).toEqual({ mode: { kind: "mode", value: "ground" } });
  });

  it("is still an error when the list does not single one out", async () => {
    const parseView = (await generateModel(PREFER_SOURCE)).generated.fn("parseView");
    expect(() =>
      parseView(viewXml(BOTH), adapter, { preferElements: ["{urn:kml}mode", "{urn:gx}mode"] }),
    ).toThrow(`${TOO_MANY} 2`);
    expect(() =>
      parseView(viewXml(`<mode>ground</mode><mode>absolute</mode>`), adapter, KML_MODE),
    ).toThrow(`${TOO_MANY} 2`);
    expect(() => parseView(viewXml(`<mode>ground</mode>${BOTH}`), adapter, KML_MODE)).toThrow(
      `${TOO_MANY} 3`,
    );
    expect(() => parseView(viewXml(`${BOTH}<dot/><line/>`), adapter, KML_MODE)).toThrow(
      /at most one of <.*dot>, <.*line>, found 2/,
    );
  });

  it("does not cover an element that occurs twice as a single property", async () => {
    const parseView = (await generateModel(PREFER_SOURCE)).generated.fn("parseView");
    expect(() =>
      parseView(viewXml(`<single>1</single><single>2</single>`), adapter, {
        preferElements: ["{urn:kml}single"],
      }),
    ).toThrow("expected at most one <single>, found 2");
  });

  it("does not affect a repeated union", async () => {
    const parseViews = (await generateModel(PREFER_SOURCE)).generated.fn("parseViews");
    expect(parseViews(viewXml(BOTH, "views"), adapter, KML_MODE)).toEqual({
      modes: [
        { kind: "mode", value: "ground" },
        { kind: "gx:mode", value: "sea" },
      ],
    });
  });

  it("is an error when the listed element is empty, so that no value is lost", async () => {
    const { generated } = await generateModel(PREFER_SOURCE);
    const parseView = generated.fn("parseView");
    const xml = `<mode/><gx:mode>sea</gx:mode>`;
    expect(() => parseView(viewXml(xml), adapter, { ...KML_MODE, ...ABSENT })).toThrow(
      `/view: ${TOO_MANY} 2`,
    );
    expect(() => parseView(viewXml(xml), adapter, KML_MODE)).toThrow(XmlDataError);
    expect(() =>
      generated.fn("parseStrictView")(viewXml(xml, "strict"), adapter, { ...KML_MODE, ...ABSENT }),
    ).toThrow(XmlDataError);
  });

  it("does not read the element it leaves out", async () => {
    const parseView = (await generateModel(PREFER_SOURCE)).generated.fn("parseView");
    const kml = { mode: { kind: "mode", value: "ground" } };
    for (const other of [`<gx:mode/>`, `<gx:mode>bogus</gx:mode>`]) {
      expect(parseView(viewXml(`<mode>ground</mode>${other}`), adapter, KML_MODE)).toEqual(kml);
      expect(
        parseView(viewXml(`<mode>ground</mode>${other}`), adapter, { ...KML_MODE, ...ABSENT }),
      ).toEqual(kml);
    }
  });
});

describe("mixed content", () => {
  it("reads text and elements in document order", async () => {
    const { project, generated } = await generateModel(MIXED_CONTENT);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    expect(generated.fn("parsePara")(PARA_XML, adapter)).toEqual({
      id: "1",
      content: [
        "Hello ",
        { kind: "b", text: "bold" },
        " and ",
        { kind: "a", href: "x", text: "link" },
        ".",
      ],
    });
    expect(generated.fn("parsePara")(`<p/>`, adapter)).toEqual({});
  });

  it("writes them back in order", async () => {
    const { generated } = await generateModel(MIXED_CONTENT);
    const para = generated.fn("parsePara")(PARA_XML, adapter);
    expect(generated.fn("buildPara")(para, adapter)).toBe(PARA_XML);
  });

  it("must be an array and the only reader of text", async () => {
    expect(
      await diagnose(`
export interface B {
  /** @xmlKind */
  kind: "b";
}

/** @xmlRoot a */
export interface A {
  single: string | B;
}

/** @xmlRoot c */
export interface C {
  /** @xmlText */
  text: string;
  content: (string | B)[];
}`),
    ).toEqual([
      "A union with string reads mixed content and must be an array",
      "Only one property may read text: use @xmlText or a union with string, not both",
    ]);
  });
});

const LIST_VALUES = `
/** @xmlRoot shape */
export interface Shape {
  /** @xmlAttribute */
  sizes: number[];
  /** @xmlAttribute */
  tags?: ("a" | "b")[];
  /** @xmlTokens */
  points: number[];
  label: Label;
}

export interface Label {
  /** @xmlText */
  words: string[];
}
`;

describe("list values", () => {
  it("reads space-separated lists from attributes, element text and text content", async () => {
    const { project, generated } = await generateModel(LIST_VALUES);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const parseShape = generated.fn("parseShape");
    expect(
      parseShape(
        `<shape sizes="1 2\t 3" tags="a b"><points> 4\n5 </points><label>hello big world</label></shape>`,
        adapter,
      ),
    ).toEqual({
      sizes: [1, 2, 3],
      tags: ["a", "b"],
      points: [4, 5],
      label: { words: ["hello", "big", "world"] },
    });
    expect(parseShape(`<shape sizes=""><points/><label/></shape>`, adapter)).toEqual({
      sizes: [],
      points: [],
      label: { words: [] },
    });
  });

  it("names the item that does not parse", async () => {
    const parseShape = (await generateModel(LIST_VALUES)).generated.fn("parseShape");
    expect(() => parseShape(`<shape sizes="1 x"><points/><label/></shape>`, adapter)).toThrow(
      '/shape/@sizes[1]: expected a number, got "x"',
    );
    expect(() =>
      parseShape(`<shape sizes="1" tags="a c"><points/><label/></shape>`, adapter),
    ).toThrow('/shape/@tags[1]: expected one of "a", "b", got "c"');
  });

  it("writes them separated by spaces", async () => {
    const buildShape = (await generateModel(LIST_VALUES)).generated.fn("buildShape");
    expect(
      buildShape(
        { sizes: [1, 2, 3], tags: ["a", "b"], points: [4, 5], label: { words: ["hi", "there"] } },
        adapter,
      ),
    ).toBe(`<shape sizes="1 2 3" tags="a b"><points>4 5</points><label>hi there</label></shape>`);
  });

  it("reports misplaced @xmlTokens", async () => {
    expect(
      await diagnose(`
/** @xmlRoot a */
export interface A {
  /**
   * @xmlAttribute
   * @xmlTokens
   */
  b: string[];
  /** @xmlTokens */
  c: string;
}`),
    ).toEqual([
      "@xmlTokens applies to elements only; attribute and text arrays are always lists",
      "@xmlTokens requires an array of string, number, boolean or string literal values",
    ]);
  });
});

const NAMESPACED_ATTRIBUTES = `
/** @xmlRoot link */
export interface Link {
  /**
   * @xmlAttribute href
   * @xmlNamespace http://www.w3.org/1999/xlink xlink
   */
  href: string;
  /** @xmlAttribute href */
  plain?: string;
  /** @xmlAttribute xml:lang */
  lang?: string;
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}
`;

describe("namespaced attributes", () => {
  it("are matched by namespace whatever prefix the document uses", async () => {
    const { project, generated } = await generateModel(NAMESPACED_ATTRIBUTES);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const parseLink = generated.fn("parseLink");
    expect(
      parseLink(
        `<link xmlns:x="http://www.w3.org/1999/xlink" x:href="a" href="b" xml:lang="en" data="d"/>`,
        adapter,
      ),
    ).toEqual({
      href: "a",
      plain: "b",
      lang: "en",
      other: { "xmlns:x": "http://www.w3.org/1999/xlink", data: "d" },
    });
    expect(() => parseLink(`<link href="b"/>`, adapter)).toThrow("/link/@xlink:href");
    expect(() => parseLink(`<link xmlns:x="urn:other" x:href="a"/>`, adapter)).toThrow(
      "/link/@xlink:href",
    );
  });

  it("are written with their prefix, declared on the root", async () => {
    const { generated } = await generateModel(NAMESPACED_ATTRIBUTES);
    expect(generated.fn("buildLink")({ href: "a", plain: "b" }, adapter)).toBe(
      `<link xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="a" href="b"/>`,
    );
  });

  it("reports prefixed and duplicate names", async () => {
    expect(
      await diagnose(`
/** @xmlRoot a */
export interface A {
  /**
   * @xmlAttribute x:b
   * @xmlNamespace urn:x x
   */
  b: string;
  /**
   * @xmlAttribute c
   * @xmlNamespace urn:x x
   */
  c: string;
  /**
   * @xmlAttribute c
   * @xmlNamespace urn:x x
   */
  d: string;
}`),
    ).toEqual([
      'Prefixed name "x:b" cannot be used in a namespace',
      'Duplicate attribute name "x:c"',
    ]);
  });
});

const XSI_TYPES = `
/** @xmlNamespace urn:s s */
export interface Shape {
  /** @xmlType */
  xsiType?: "Shape";
  /** @xmlAttribute */
  id?: string;
}

/** @xmlNamespace urn:s s */
export interface Circle {
  /** @xmlType */
  xsiType: "Circle";
  /** @xmlAttribute */
  id?: string;
  radius: number;
}

export interface Square {
  /** @xmlType urn:s s */
  xsiType: "Square";
  side: number;
}

/**
 * @xmlRoot drawing
 * @xmlNamespace urn:s s
 */
export interface Drawing {
  shape: (Shape | Circle | Square)[];
  main?: Circle | Square;
}
`;

const XSI = "http://www.w3.org/2001/XMLSchema-instance";

describe("xsi:type unions", () => {
  it("pick the member named by xsi:type, or the default member", async () => {
    const { project, generated } = await generateModel(XSI_TYPES);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const parseDrawing = generated.fn("parseDrawing");
    expect(
      parseDrawing(
        `<d:drawing xmlns:d="urn:s" xmlns:i="${XSI}"><d:shape id="a"/><d:shape i:type="d:Circle" id="b"><d:radius>2</d:radius></d:shape><d:shape i:type="d:Shape"/><d:shape i:type="d:Square"><side>3</side></d:shape><d:main i:type=" d:Square "><side>1</side></d:main></d:drawing>`,
        adapter,
      ),
    ).toEqual({
      shape: [
        { id: "a" },
        { xsiType: "Circle", id: "b", radius: 2 },
        { xsiType: "Shape" },
        { xsiType: "Square", side: 3 },
      ],
      main: { xsiType: "Square", side: 1 },
    });
  });

  it("report unknown or missing types", async () => {
    const parseDrawing = (await generateModel(XSI_TYPES)).generated.fn("parseDrawing");
    expect(() =>
      parseDrawing(
        `<d:drawing xmlns:d="urn:s" xmlns:i="${XSI}"><d:shape i:type="d:Hexagon"/></d:drawing>`,
        adapter,
      ),
    ).toThrow('/drawing/shape[0]: unknown xsi:type "{urn:s}Hexagon"');
    expect(() => parseDrawing(`<d:drawing xmlns:d="urn:s"><d:main/></d:drawing>`, adapter)).toThrow(
      "/drawing/main: missing xsi:type",
    );
  });

  it("write xsi:type for members other than the default", async () => {
    const { generated } = await generateModel(XSI_TYPES);
    expect(
      generated.fn("buildDrawing")(
        {
          shape: [{ id: "a" }, { xsiType: "Circle", radius: 2 }, { xsiType: "Shape" }],
        },
        adapter,
      ),
    ).toBe(
      `<s:drawing xmlns:s="urn:s" xmlns:xsi="${XSI}"><s:shape id="a"/><s:shape xsi:type="s:Circle"><s:radius>2</s:radius></s:shape><s:shape xsi:type="s:Shape"/></s:drawing>`,
    );
  });

  it("reports invalid @xmlType unions", async () => {
    expect(
      await diagnose(`
export interface A {
  /** @xmlType */
  t?: "A";
}

export interface B {
  /** @xmlType */
  t?: "B";
}

export interface C {
  /** @xmlType */
  t: "A";
}

export interface D {
  /** @xmlType */
  t: string;
}

export interface E {
  /** @xmlKind */
  k: "e";
}

/** @xmlRoot r */
export interface R {
  twoDefaults: A | B;
  sameName: A | C;
  mixed: A | E;
  d?: D;
}`),
    ).toEqual([
      "Only one member of an @xmlType union may have an optional @xmlType property",
      'Union members share the @xmlType "A"',
      "Every member of a union must have an @xmlKind property",
      "@xmlType requires a single string literal type",
    ]);
  });
});

const CLASSES = `
export class Item {
  /** @xmlAttribute */
  declare readonly id: string;
  declare readonly label?: string;

  constructor(init: Omit<Item, "describe">) {
    Object.assign(this, init);
  }

  describe(): string {
    return this.label ?? this.id;
  }
}

export class Tagged extends Item {
  /** @xmlAttribute */
  declare readonly tag: string;

  constructor(init: Omit<Tagged, "describe">) {
    super(init);
  }
}

/** @xmlRoot list */
export class List {
  declare readonly item: readonly Item[];
  declare readonly tagged?: Tagged;

  constructor(init: List) {
    Object.assign(this, init);
  }
}
`;

describe("inheritance", () => {
  it("writes inherited attributes and elements before the type's own", async () => {
    const { generated } = await generateModel(`
export interface Grand {
  /** @xmlAttribute */
  g: string;
  first: string;
}

export interface Base extends Grand {
  /** @xmlAttribute */
  id: string;
  a: string;
}

/** @xmlRoot d */
export interface Derived extends Base {
  /** @xmlAttribute */
  tag: string;
  b: string;
}`);
    expect(
      generated.fn("buildDerived")(
        { g: "0", id: "1", tag: "t", first: "f", a: "x", b: "y" },
        adapter,
      ),
    ).toBe(`<d g="0" id="1" tag="t"><first>f</first><a>x</a><b>y</b></d>`);
  });
});

describe("classes", () => {
  it("are read as instances, constructed with their fields", async () => {
    const { project, generated } = await generateModel(CLASSES);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const xml = `<list><item id="1"><label>One</label></item><item id="2"/><tagged id="3" tag="t"/></list>`;
    const list: unknown = generated.fn("parseList")(xml, adapter);
    expect(list).toEqual({
      item: [{ id: "1", label: "One" }, { id: "2" }],
      tagged: { id: "3", tag: "t" },
    });
    const classes = await project.load("model.ts");
    expect(list).toBeInstanceOf(classes.fn("List"));
    expect(list).toHaveProperty(["tagged"], expect.any(classes.fn("Tagged")));
    expect(list).toHaveProperty(["item", 0, "describe"], expect.any(Function));
    expect(generated.fn("buildList")(list, adapter)).toBe(xml);
  });

  it("must not be abstract", async () => {
    expect(
      await diagnose(`
export abstract class A {
  declare readonly b: string;
}

/** @xmlRoot r */
export class R {
  declare readonly a: A;

  constructor(init: R) {
    Object.assign(this, init);
  }
}`),
    ).toEqual(["Class 'A' is abstract and cannot be constructed"]);
  });
});

describe("number or literal unions", () => {
  it("accepts the literals or a number and rejects anything else", async () => {
    const parseDoc = (await generateModel(DOCUMENT)).generated.fn("parseDoc");
    expect(() => parseDoc(`<doc><h level="high">T</h></doc>`, adapter)).toThrow(
      `/doc/h[0]/@level: expected a number or one of "auto", got "high"`,
    );
  });
});

describe("white space around a boolean", () => {
  const FLAGS = `
/** @xmlRoot flags */
export interface Flags {
  /** @xmlAttribute */
  on?: boolean;
  /** @xmlElement flag */
  flags: boolean[];
}
`;

  it.each([
    [" true ", true],
    ["\ttrue\t", true],
    ["\n    true\n  ", true],
    ["\r\nfalse\r\n", false],
    [" 1 ", true],
    ["\n0\t", false],
  ])("reads the element text %j", async (text, value) => {
    const parseFlags = (await generateModel(FLAGS)).generated.fn("parseFlags");
    expect(parseFlags(`<flags><flag>${text}</flag></flags>`, adapter)).toEqual({ flags: [value] });
  });

  it.each([
    ["  true ", true],
    [" false  ", false],
    [" 1", true],
    ["0 ", false],
  ])("reads the attribute value %j", async (text, value) => {
    const parseFlags = (await generateModel(FLAGS)).generated.fn("parseFlags");
    expect(parseFlags(`<flags on="${text}"/>`, adapter)).toEqual({ on: value, flags: [] });
  });

  it("is read from an attribute written with character references", async () => {
    // Without the references, a parser turns a tab or a line break in an attribute into a space.
    const parseFlags = (await generateModel(FLAGS)).generated.fn("parseFlags");
    expect(parseFlags(`<flags on="&#9;true&#10;&#13;"/>`, adapter)).toEqual({
      on: true,
      flags: [],
    });
  });

  it.each([
    ["tr ue", "tr ue"],
    ["1 0", "1 0"],
    // A no-break space is not white space in XML Schema.
    ["\u00a0true\u00a0", "\u00a0true\u00a0"],
    ["\u00a01", "\u00a01"],
    [" \u2003false", " \u2003false"],
    ["   ", "   "],
  ])("rejects %j, quoting the text as written", async (text, quoted) => {
    const parseFlags = (await generateModel(FLAGS)).generated.fn("parseFlags");
    expect(() => parseFlags(`<flags><flag>${text}</flag></flags>`, adapter)).toThrow(
      `/flags/flag[0]: expected a boolean, got "${quoted}"`,
    );
    expect(() => parseFlags(`<flags on="${text}"/>`, adapter)).toThrow(
      `/flags/@on: expected a boolean, got "${quoted}"`,
    );
  });

  it("quotes the text as written when the value is wrong", async () => {
    const parseFlags = (await generateModel(FLAGS)).generated.fn("parseFlags");
    expect(() => parseFlags(`<flags><flag> yes </flag></flags>`, adapter)).toThrow(
      `/flags/flag[0]: expected a boolean, got " yes "`,
    );
  });
});

const SWITCHES = `
/** @xmlRoot switches */
export interface Switches {
  /** @xmlAttribute */
  on?: boolean;
  /**
   * @xmlAttribute on
   * @xmlNamespace urn:q q
   */
  qualified?: boolean;
  /** @xmlAttribute */
  bits?: boolean[];
  flag?: boolean;
  /** @xmlElement each */
  each?: boolean[];
  /**
   * @xmlList group
   * @xmlItem item
   */
  group?: boolean[];
  maybe?: boolean | null;
  /** @xmlTokens */
  row?: boolean[];
  inner?: Inner;
  soft?: Soft;
  only?: Yes | No;
  typed?: Plain | Fancy;
}

export interface Inner {
  /** @xmlText */
  value: boolean;
}

export interface Soft {
  /** @xmlText */
  value?: boolean;
}

export interface Yes {
  /** @xmlKind */
  kind: "yes";
  /** @xmlAttribute */
  sure: boolean;
}

export interface No {
  /** @xmlKind */
  kind: "no";
}

export interface Plain {
  /** @xmlType */
  type?: "Plain";
  /** @xmlAttribute */
  set?: boolean;
}

export interface Fancy {
  /** @xmlType */
  type: "Fancy";
  /** @xmlAttribute */
  set?: boolean;
}

/** @xmlRoot levers */
export interface Levers {
  levers: (Up | Down)[];
}

export interface Up {
  /** @xmlKind */
  kind: "up";
  /** @xmlAttribute */
  held: boolean;
}

export interface Down {
  /** @xmlKind */
  kind: "down";
}

/** @xmlRoot words */
export interface Words {
  content: (string | Mark)[];
}

export interface Mark {
  /** @xmlKind */
  kind: "mark";
  /** @xmlAttribute */
  strong: boolean;
}
`;

const SWITCHES_XML =
  `<switches xmlns:x="urn:q" xmlns:xsi="${XSI}" on="TRUE" x:on="False" bits="True FALSE 1">` +
  `<flag> TRUE </flag><each>True</each><each>fAlSe</each><each>0</each>` +
  `<group><item>FALSE</item><item>true</item></group><maybe>True</maybe><row>TRUE false</row>` +
  `<inner>False</inner><soft>TRUE</soft><yes sure="TRUE"/>` +
  `<typed xsi:type="Fancy" set="True"/></switches>`;

describe("read options", () => {
  it("are an optional third argument of the parse functions", async () => {
    const { project } = await generateModel(SWITCHES);
    await project.write(
      "use.ts",
      `import type { XmlAdapter, XmlReadOptions } from "@xmlez/adapter";
import { parseSwitches } from "./out.xml.js";
declare const adapter: XmlAdapter;
const options: XmlReadOptions = { booleans: "ignoreCase" };
export const results = [
  parseSwitches("", adapter),
  parseSwitches("", adapter, undefined),
  parseSwitches("", adapter, {}),
  parseSwitches("", adapter, options),
];
export const third: Parameters<typeof parseSwitches>[2] = options;
`,
    );
    expect(project.typeErrors(["model.ts", "out.xml.ts", "use.ts"])).toEqual([]);
    await project.write(
      "misuse.ts",
      `import type { XmlAdapter } from "@xmlez/adapter";
import { parseSwitches } from "./out.xml.js";
declare const adapter: XmlAdapter;
export const result = parseSwitches("", adapter, { booleans: "loose" });
`,
    );
    expect(project.typeErrors(["misuse.ts"])).toEqual([
      `Type '"loose"' is not assignable to type '"exact" | "ignoreCase" | undefined'.`,
    ]);
  });

  describe("booleans", () => {
    it("reads any capitalisation of true and false with ignoreCase, wherever a boolean is read", async () => {
      const { generated } = await generateModel(SWITCHES);
      expect(
        generated.fn("parseSwitches")(SWITCHES_XML, adapter, { booleans: "ignoreCase" }),
      ).toEqual({
        on: true,
        qualified: false,
        bits: [true, false, true],
        flag: true,
        each: [true, false, false],
        group: [false, true],
        maybe: true,
        row: [true, false],
        inner: { value: false },
        soft: { value: true },
        only: { kind: "yes", sure: true },
        typed: { type: "Fancy", set: true },
      });
      expect(
        generated.fn("parseLevers")(`<levers><down/><up held="TRUE"/></levers>`, adapter, {
          booleans: "ignoreCase",
        }),
      ).toEqual({ levers: [{ kind: "down" }, { kind: "up", held: true }] });
      expect(
        generated.fn("parseWords")(`<words>a <mark strong="False"/></words>`, adapter, {
          booleans: "ignoreCase",
        }),
      ).toEqual({ content: ["a ", { kind: "mark", strong: false }] });
    });

    it.each([
      ["no options", undefined],
      ["empty options", {}],
      ["exact", { booleans: "exact" }],
    ])("reads only true, false, 1 and 0 with %s", async (_name, options) => {
      const parseSwitches = (await generateModel(SWITCHES)).generated.fn("parseSwitches");
      const parse = (xml: string): unknown =>
        options === undefined ? parseSwitches(xml, adapter) : parseSwitches(xml, adapter, options);
      expect(parse(`<switches on="true" bits="1 0"><flag>false</flag></switches>`)).toEqual({
        on: true,
        bits: [true, false],
        flag: false,
      });
      expect(() => parse(`<switches on="TRUE"/>`)).toThrow(
        `/switches/@on: expected a boolean, got "TRUE"`,
      );
      expect(() => parse(`<switches><flag>False</flag></switches>`)).toThrow(
        `/switches/flag: expected a boolean, got "False"`,
      );
      expect(() => parse(`<switches><inner>True</inner></switches>`)).toThrow(
        `/switches/inner: expected a boolean, got "True"`,
      );
    });

    it.each(["yes", "on", "T", "TRUE1", "tr ue", "\u00a0TRUE", ""])(
      "still rejects %j with ignoreCase",
      async (text) => {
        const parseSwitches = (await generateModel(SWITCHES)).generated.fn("parseSwitches");
        expect(() =>
          parseSwitches(`<switches><flag>${text}</flag></switches>`, adapter, {
            booleans: "ignoreCase",
          }),
        ).toThrow(`/switches/flag: expected a boolean, got "${text}"`);
      },
    );

    it("does not change what is written", async () => {
      const { generated } = await generateModel(SWITCHES);
      const value = generated.fn("parseSwitches")(
        `<switches on="TRUE"><flag>False</flag></switches>`,
        adapter,
        { booleans: "ignoreCase" },
      );
      expect(generated.fn("buildSwitches")(value, adapter)).toBe(
        `<switches xmlns:xsi="${XSI}" xmlns:q="urn:q" on="true"><flag>false</flag></switches>`,
      );
    });
  });
});

const ATLAS = `
import type { XmlNode } from "@xmlez/adapter";

/**
 * @xmlRoot atlas
 * @xmlNamespace urn:new n
 */
export interface Atlas {
  /** @xmlAttribute */
  version?: string;
  /**
   * @xmlAttribute rank
   * @xmlNamespace urn:new n
   */
  rank?: number;
  place?: Place[];
  /** @xmlAny */
  extra?: XmlNode[];
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}

/**
 * @xmlRoot sketch
 * @xmlNamespace urn:new n
 */
export interface Sketch {
  shape?: Round | Flat;
}

/** @xmlNamespace urn:new n */
export interface Place {
  /** @xmlAttribute */
  id: string;
  name?: string;
  sealed?: boolean | null;
}

/** @xmlNamespace urn:new n */
export interface Round {
  /** @xmlType */
  type?: "Round";
}

/** @xmlNamespace urn:new n */
export interface Flat {
  /** @xmlType */
  type: "Flat";
}
`;

const OLD_TO_NEW = { namespaceAliases: { "urn:old": "urn:new" } };

describe("namespaceAliases", () => {
  it("is off without the option", async () => {
    const parseAtlas = (await generateModel(ATLAS)).generated.fn("parseAtlas");
    expect(() => parseAtlas(`<atlas xmlns="urn:old"/>`, adapter)).toThrow(
      "/: expected root <{urn:new}atlas>, got <atlas>",
    );
    expect(() => parseAtlas(`<atlas xmlns="urn:old"/>`, adapter, {})).toThrow("expected root");
    expect(() => parseAtlas(`<atlas xmlns="urn:old"/>`, adapter, { namespaceAliases: {} })).toThrow(
      "expected root",
    );
  });

  it("reads the root and nested elements of an aliased namespace", async () => {
    const { project, generated } = await generateModel(ATLAS);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const parseAtlas = generated.fn("parseAtlas");
    const value = {
      version: "1",
      place: [{ id: "a", name: "A" }, { id: "b" }],
    };
    expect(
      parseAtlas(
        `<atlas xmlns="urn:old" version="1"><place id="a"><name>A</name></place><place id="b"/></atlas>`,
        adapter,
        OLD_TO_NEW,
      ),
    ).toEqual({ ...value, other: { xmlns: "urn:old" } });
    expect(
      parseAtlas(
        `<o:atlas xmlns:o="urn:old" version="1"><o:place id="a"><o:name>A</o:name></o:place><o:place id="b"/></o:atlas>`,
        adapter,
        OLD_TO_NEW,
      ),
    ).toEqual({ ...value, other: { "xmlns:o": "urn:old" } });
  });

  it("still reads the namespace of the types, and both in one document", async () => {
    const parseAtlas = (await generateModel(ATLAS)).generated.fn("parseAtlas");
    expect(
      parseAtlas(
        `<n:atlas xmlns:n="urn:new" xmlns:o="urn:old"><o:place id="a"/><n:place id="b"/></n:atlas>`,
        adapter,
        OLD_TO_NEW,
      ),
    ).toMatchObject({ place: [{ id: "a" }, { id: "b" }] });
  });

  it("applies to a declaration made on a nested element", async () => {
    const parseAtlas = (await generateModel(ATLAS)).generated.fn("parseAtlas");
    expect(
      parseAtlas(
        `<n:atlas xmlns:n="urn:new"><place xmlns="urn:old" id="a"><name>A</name></place><n:place id="b"><x:name xmlns:x="urn:old">B</x:name></n:place></n:atlas>`,
        adapter,
        OLD_TO_NEW,
      ),
    ).toMatchObject({
      place: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
    });
  });

  it("applies to prefixed attributes, xsi:type and xsi:nil", async () => {
    const { generated } = await generateModel(ATLAS);
    const options = { namespaceAliases: { "urn:old": "urn:new", "urn:old-xsi": XSI } };
    expect(
      generated.fn("parseAtlas")(
        `<o:atlas xmlns:o="urn:old" xmlns:i="urn:old-xsi" o:rank="2"><o:place id="a"><o:sealed i:nil="true"/></o:place></o:atlas>`,
        adapter,
        options,
      ),
    ).toEqual({
      rank: 2,
      place: [{ id: "a", sealed: null }],
      other: { "xmlns:o": "urn:old", "xmlns:i": "urn:old-xsi" },
    });
    const parseSketch = generated.fn("parseSketch");
    const sketch = `<o:sketch xmlns:o="urn:old" xmlns:i="urn:old-xsi"><o:shape i:type="o:Flat"/></o:sketch>`;
    expect(parseSketch(sketch, adapter, options)).toEqual({ shape: { type: "Flat" } });
    // The element is read, but its xsi:type is in a namespace that is not aliased.
    expect(parseSketch(sketch, adapter, OLD_TO_NEW)).toEqual({ shape: {} });
    expect(() =>
      parseSketch(sketch, adapter, { namespaceAliases: { "urn:old-xsi": XSI } }),
    ).toThrow("expected root");
  });

  it("leaves raw content and other attributes as written, with the namespaces the document declared", async () => {
    const parseAtlas = (await generateModel(ATLAS)).generated.fn("parseAtlas");
    expect(
      parseAtlas(
        `<o:atlas xmlns:o="urn:old" o:extra="e"><o:place id="a"/><o:unknown o:x="1"><o:place id="raw"/></o:unknown></o:atlas>`,
        adapter,
        OLD_TO_NEW,
      ),
    ).toEqual({
      place: [{ id: "a" }],
      extra: [
        {
          "o:unknown": [{ "o:place": [], ":@": { "@_id": "raw" } }],
          ":@": { "@_xmlns:o": "urn:old", "@_o:x": "1" },
        },
      ],
      other: { "xmlns:o": "urn:old", "o:extra": "e" },
    });
  });

  it('reads names in no namespace through the key "", but not unprefixed attributes', async () => {
    const { generated } = await generateModel(ATLAS);
    const parseAtlas = generated.fn("parseAtlas");
    const options = { namespaceAliases: { "": "urn:new" } };
    expect(() => parseAtlas(`<atlas/>`, adapter)).toThrow(
      "/: expected root <{urn:new}atlas>, got <atlas>",
    );
    expect(
      parseAtlas(
        `<atlas version="1" rank="9"><place id="a"><name>A</name></place></atlas>`,
        adapter,
        options,
      ),
    ).toEqual({
      version: "1",
      place: [{ id: "a", name: "A" }],
      // rank is in no namespace, so it is not the rank of urn:new.
      other: { rank: "9" },
    });
    expect(
      generated.fn("parseSketch")(
        `<sketch xmlns:xsi="${XSI}"><shape xsi:type="Flat"/></sketch>`,
        adapter,
        options,
      ),
    ).toEqual({ shape: { type: "Flat" } });
    // The key "" is for names in no namespace, not for those of another one.
    expect(() => parseAtlas(`<atlas xmlns="urn:old"/>`, adapter, options)).toThrow("expected root");
    // Nor for a prefix that has no declaration.
    expect(parseAtlas(`<atlas><u:place id="a"/></atlas>`, adapter, options)).toEqual({
      extra: [{ "u:place": [], ":@": { "@_id": "a" } }],
    });
  });

  it("does not chain aliases", async () => {
    const parseAtlas = (await generateModel(ATLAS)).generated.fn("parseAtlas");
    const options = { namespaceAliases: { "urn:older": "urn:old", "urn:old": "urn:new" } };
    expect(parseAtlas(`<atlas xmlns="urn:old"/>`, adapter, options)).toEqual({
      other: { xmlns: "urn:old" },
    });
    expect(() => parseAtlas(`<atlas xmlns="urn:older"/>`, adapter, options)).toThrow(
      "/: expected root <{urn:new}atlas>, got <atlas>",
    );
  });

  it("rejects an alias to no namespace before it reads the document", async () => {
    const parseAtlas = (await generateModel(ATLAS)).generated.fn("parseAtlas");
    const parse = (): unknown =>
      parseAtlas(`<not well-formed`, adapter, {
        namespaceAliases: { "urn:old": "urn:new", "urn:other": "" },
      });
    expect(parse).toThrow(TypeError);
    expect(parse).toThrow(
      'Invalid read options: namespaceAliases reads "urn:other" as "", and a namespace cannot be read as no namespace',
    );
    expect(parse).not.toThrow(XmlDataError);
  });

  it("does not change what is written", async () => {
    const { generated } = await generateModel(ATLAS);
    const value = generated.fn("parseAtlas")(
      `<o:atlas xmlns:o="urn:old" o:rank="2"><o:place id="a"/></o:atlas>`,
      adapter,
      OLD_TO_NEW,
    );
    expect(generated.fn("buildAtlas")({ rank: 2, place: [{ id: "a" }] }, adapter)).toBe(
      `<n:atlas xmlns:n="urn:new" xmlns:xsi="${XSI}" n:rank="2"><n:place id="a"/></n:atlas>`,
    );
    expect(value).toEqual({ rank: 2, place: [{ id: "a" }], other: { "xmlns:o": "urn:old" } });
  });
});

const GAUGE = `
/** @xmlRoot gauge */
export interface Gauge {
  /** @xmlAttribute */
  level?: number;
  /** @xmlAttribute */
  live?: boolean;
  /** @xmlAttribute */
  mode?: "a" | "b";
  /**
   * @xmlAttribute level
   * @xmlNamespace urn:q q
   */
  qualified?: number;
  /** @xmlAttribute */
  label?: string;
  /** @xmlAttribute */
  sizes?: number[];
  count?: number;
  on?: boolean;
  shape?: "x" | "y";
  span?: number | "auto";
  blankable?: "" | "z";
  name?: string;
  /** @xmlElement n */
  ns?: number[];
  /**
   * @xmlList group
   * @xmlItem item
   */
  group?: boolean[];
  maybe?: number | null;
  /** @xmlElement each */
  each?: (number | null)[];
  /** @xmlTokens */
  row?: number[];
  inner?: Inner;
  soft?: Soft;
}

export interface Inner {
  /** @xmlText */
  value: number;
}

export interface Soft {
  /** @xmlText */
  value?: "x" | "y";
}

/** @xmlRoot strict */
export interface Strict {
  /** @xmlAttribute */
  id: number;
  count: boolean;
  /**
   * @xmlList group
   * @xmlItem item
   */
  group: number[];
}
`;

describe("emptyScalars", () => {
  it.each([
    [`<gauge level=""/>`, `/gauge/@level: expected a number, got ""`],
    [`<gauge live=" "/>`, `/gauge/@live: expected a boolean, got " "`],
    [`<gauge mode=""/>`, `/gauge/@mode: expected one of "a", "b", got ""`],
    [`<gauge><count/></gauge>`, `/gauge/count: expected a number, got ""`],
    [`<gauge><on/></gauge>`, `/gauge/on: expected a boolean, got ""`],
    [`<gauge><shape/></gauge>`, `/gauge/shape: expected one of "x", "y", got ""`],
    [`<gauge><span/></gauge>`, `/gauge/span: expected a number or one of "auto", got ""`],
    [`<gauge><n>1</n><n/></gauge>`, `/gauge/n[1]: expected a number, got ""`],
    [`<gauge><inner/></gauge>`, `/gauge/inner: expected a number, got ""`],
    [`<gauge><soft> </soft></gauge>`, `/gauge/soft: expected one of "x", "y", got " "`],
  ])("is an error by default: %s", async (xml, message) => {
    const parseGauge = (await generateModel(GAUGE)).generated.fn("parseGauge");
    expect(() => parseGauge(xml, adapter)).toThrow(message);
    expect(() => parseGauge(xml, adapter, {})).toThrow(message);
    expect(() => parseGauge(xml, adapter, { emptyScalars: "error" })).toThrow(message);
  });

  it("leaves out empty optional numbers, booleans and enumerations with absent", async () => {
    const { project, generated } = await generateModel(GAUGE);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const parseGauge = generated.fn("parseGauge");
    expect(
      parseGauge(
        `<gauge xmlns:q="urn:q" level="" live=" " mode="" q:level=""><count/><on> </on><shape></shape><span>\n\t</span><soft>\r\n</soft></gauge>`,
        adapter,
        ABSENT,
      ),
    ).toEqual({ soft: {} });
  });

  it("still reads the values that are there", async () => {
    const parseGauge = (await generateModel(GAUGE)).generated.fn("parseGauge");
    expect(
      parseGauge(
        `<gauge xmlns:q="urn:q" level="1" live="true" mode="b" q:level="2"><count> 3 </count><on>0</on><shape>y</shape><span>auto</span><inner>4</inner><soft>x</soft></gauge>`,
        adapter,
        ABSENT,
      ),
    ).toEqual({
      level: 1,
      live: true,
      mode: "b",
      qualified: 2,
      count: 3,
      on: false,
      shape: "y",
      span: "auto",
      inner: { value: 4 },
      soft: { value: "x" },
    });
    expect(() => parseGauge(`<gauge><count>many</count></gauge>`, adapter, ABSENT)).toThrow(
      `/gauge/count: expected a number, got "many"`,
    );
  });

  it("leaves the empty occurrences of a repeated element out", async () => {
    const parseGauge = (await generateModel(GAUGE)).generated.fn("parseGauge");
    expect(
      parseGauge(
        `<gauge><n>1</n><n/><n> 2 </n><n> </n><group><item/><item>true</item><item> </item></group></gauge>`,
        adapter,
        ABSENT,
      ),
    ).toEqual({ ns: [1, 2], group: [true] });
    expect(parseGauge(`<gauge><n/><group><item/></group></gauge>`, adapter, ABSENT)).toEqual({
      group: [],
    });
  });

  it("fails with missing required value when a required one is empty", async () => {
    const parseStrict = (await generateModel(GAUGE)).generated.fn("parseStrict");
    expect(parseStrict(`<strict id="1"><count>1</count></strict>`, adapter, ABSENT)).toEqual({
      id: 1,
      count: true,
      group: [],
    });
    expect(() => parseStrict(`<strict id=""><count>1</count></strict>`, adapter, ABSENT)).toThrow(
      "/strict/@id: missing required value",
    );
    expect(() => parseStrict(`<strict id="1"><count> </count></strict>`, adapter, ABSENT)).toThrow(
      "/strict/count: missing required value",
    );
  });

  it("does not affect strings, token lists and enumerations that have an empty value", async () => {
    const parseGauge = (await generateModel(GAUGE)).generated.fn("parseGauge");
    const xml = `<gauge label="" sizes=""><blankable/><name/><row/></gauge>`;
    const value = { label: "", sizes: [], blankable: "", name: "", row: [] };
    expect(parseGauge(xml, adapter)).toEqual(value);
    expect(parseGauge(xml, adapter, ABSENT)).toEqual(value);
    expect(parseGauge(`<gauge><name> </name></gauge>`, adapter, ABSENT)).toEqual({ name: " " });
  });

  it("reads xsi:nil before it looks at the text", async () => {
    const parseGauge = (await generateModel(GAUGE)).generated.fn("parseGauge");
    expect(
      parseGauge(
        `<gauge xmlns:xsi="${XSI}"><maybe xsi:nil="true"/><each xsi:nil="true"/><each/><each>5</each></gauge>`,
        adapter,
        ABSENT,
      ),
    ).toEqual({ maybe: null, each: [null, 5] });
    expect(parseGauge(`<gauge><maybe/></gauge>`, adapter, ABSENT)).toEqual({});
  });

  it("counts only the white space of XML Schema as empty", async () => {
    const parseGauge = (await generateModel(GAUGE)).generated.fn("parseGauge");
    expect(() => parseGauge(`<gauge><count>\u00a0</count></gauge>`, adapter, ABSENT)).toThrow(
      `/gauge/count: expected a number, got "\u00a0"`,
    );
    expect(() => parseGauge(`<gauge><on>\u2003</on></gauge>`, adapter, ABSENT)).toThrow(
      `/gauge/on: expected a boolean, got "\u2003"`,
    );
  });

  it("does not change what is written", async () => {
    const { generated } = await generateModel(GAUGE);
    const value = generated.fn("parseGauge")(
      `<gauge level=""><count/><name/><n/><n>1</n></gauge>`,
      adapter,
      ABSENT,
    );
    expect(value).toEqual({ name: "", ns: [1] });
    expect(generated.fn("buildGauge")(value, adapter)).toBe(
      `<gauge xmlns:q="urn:q" xmlns:xsi="${XSI}"><name/><n>1</n></gauge>`,
    );
  });
});

const WRAPPERS = `
/** @xmlRoot alt */
export interface Alt {
  /** @xmlKind */
  kind: "alt";
  /** @xmlAttribute */
  id?: string;
  /**
   * @xmlAttribute ref
   * @xmlNamespace urn:q q
   */
  ref?: string;
  /** @xmlText */
  value: "x" | "y";
}

export interface Num {
  /** @xmlKind */
  kind: "num";
  /** @xmlText */
  value: number;
}

export interface Soft {
  /** @xmlKind */
  kind: "soft";
  /** @xmlText */
  value?: number;
}

export interface Str {
  /** @xmlKind */
  kind: "str";
  /** @xmlText */
  value: string;
}

export interface Extra {
  /** @xmlAnyAttribute */
  extra?: Record<string, string>;
  /** @xmlText */
  value: boolean;
}

export class Boxed {
  /** @xmlText */
  value: number;
  constructor(fields: { value: number }) {
    this.value = fields.value;
  }
}

export interface Plain {
  /** @xmlType */
  type?: "Plain";
  /** @xmlText */
  value: number;
}

export interface Fancy {
  /** @xmlType */
  type: "Fancy";
  /** @xmlAttribute */
  unit?: string;
  /** @xmlText */
  value: number;
}

/** @xmlRoot box */
export interface Box {
  union?: Alt | Num | Soft | Str;
  single?: Num;
  boxed?: Boxed;
  extra?: Extra;
  /** @xmlElement rep */
  reps?: Num[];
  /**
   * @xmlList group
   * @xmlItem item
   */
  group?: Num[];
  typed?: Plain | Fancy;
  /** @xmlElement each */
  each?: (Plain | Fancy)[];
  maybe?: Num | null;
  /** @xmlElement nils */
  nils?: (Num | null)[];
}

/** @xmlRoot strict */
export interface StrictBox {
  union: Alt | Num;
  single: Num;
}

/** @xmlRoot items */
export interface Items {
  items: (Alt | Num)[];
}

/** @xmlRoot mix */
export interface Mix {
  items: (string | Alt | Num)[];
}
`;

describe("emptyScalars with elements read as objects", () => {
  it("generates code that type-checks", async () => {
    const { project } = await generateModel(WRAPPERS);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
  });

  it.each([
    ["in a union", `<alt/>`],
    ["with only white space", `<num> \n\t</num>`],
    ["as a single property", `<single/>`],
    ["read as a class", `<boxed/>`],
    ["repeated", `<rep/><rep> </rep>`],
    ["without xsi:type", `<typed/>`],
    ["with xsi:type", `<typed xsi:type="Fancy"/>`],
    ["repeated, with xsi:type", `<each/><each xsi:type="Fancy"/>`],
    ["that may be nil", `<maybe/>`],
    ["with an attribute its type does not read", `<single id="a"/>`],
    ["with a namespace declaration", `<alt xmlns:z="urn:z" xmlns="urn:d"/>`],
    ["with any attributes, but only xmlns and xsi ones", `<extra xmlns:z="urn:z" xsi:nil="0"/>`],
    [
      "with an xsi attribute under another prefix",
      `<extra xmlns:i="${XSI}" i:schemaLocation="urn:a a.xsd"/>`,
    ],
  ])("leaves an empty element out: %s", async (_case, content) => {
    const parseBox = (await generateModel(WRAPPERS)).generated.fn("parseBox");
    const xml = `<box xmlns:xsi="${XSI}">${content}</box>`;
    expect(parseBox(xml, adapter, ABSENT)).toEqual({});
    expect(() => parseBox(xml, adapter)).toThrow(/expected (a number|a boolean|one of)/);
    expect(() => parseBox(xml, adapter, { emptyScalars: "error" })).toThrow(XmlDataError);
  });

  it("leaves only the empty occurrences out", async () => {
    const { generated } = await generateModel(WRAPPERS);
    expect(
      generated.fn("parseBox")(
        `<box xmlns:xsi="${XSI}"><rep/><rep>1</rep><group><item/><item>2</item></group><each/><each xsi:type="Fancy" unit="m">3</each><nils/><nils xsi:nil="true"/><nils>4</nils></box>`,
        adapter,
        ABSENT,
      ),
    ).toEqual({
      reps: [{ kind: "num", value: 1 }],
      group: [{ kind: "num", value: 2 }],
      each: [{ type: "Fancy", unit: "m", value: 3 }],
      nils: [null, { kind: "num", value: 4 }],
    });
    expect(
      generated.fn("parseItems")(`<items><alt/><num>1</num><num/></items>`, adapter, ABSENT),
    ).toEqual({ items: [{ kind: "num", value: 1 }] });
    expect(generated.fn("parseMix")(`<mix>a<alt/>b<num>1</num></mix>`, adapter, ABSENT)).toEqual({
      items: ["a", "b", { kind: "num", value: 1 }],
    });
  });

  it.each([
    [`<alt id="a"/>`, "/box/alt: missing required value"],
    [`<alt q:ref="a"/>`, "/box/alt: missing required value"],
    [`<extra other="a"/>`, "/box/extra: missing required value"],
    [`<typed xsi:type="Fancy" unit="m"/>`, "/box/typed: missing required value"],
    [`<rep>1</rep><rep><sub/></rep>`, "/box/rep[1]: missing required value"],
  ])("keeps the error when something would be lost: %s", async (content, message) => {
    const parseBox = (await generateModel(WRAPPERS)).generated.fn("parseBox");
    expect(() =>
      parseBox(`<box xmlns:xsi="${XSI}" xmlns:q="urn:q">${content}</box>`, adapter, ABSENT),
    ).toThrow(message);
  });

  it("fails at the element when a required one, or the root, is empty", async () => {
    const { generated } = await generateModel(WRAPPERS);
    const parseStrictBox = generated.fn("parseStrictBox");
    expect(() =>
      parseStrictBox(`<strict><alt/><single>1</single></strict>`, adapter, ABSENT),
    ).toThrow("/strict/alt: missing required value");
    expect(() => parseStrictBox(`<strict><num>1</num><single/></strict>`, adapter, ABSENT)).toThrow(
      "/strict/single: missing required value",
    );
    expect(() => generated.fn("parseAlt")(`<alt/>`, adapter, ABSENT)).toThrow(
      "/alt: missing required value",
    );
  });

  it("does not affect wrappers with a value, a string or an optional text", async () => {
    const parseBox = (await generateModel(WRAPPERS)).generated.fn("parseBox");
    const read = (content: string): unknown => parseBox(`<box>${content}</box>`, adapter, ABSENT);
    expect(read(`<alt id="a">x</alt>`)).toEqual({ union: { kind: "alt", id: "a", value: "x" } });
    expect(read(`<str/>`)).toEqual({ union: { kind: "str", value: "" } });
    expect(read(`<soft/>`)).toEqual({ union: { kind: "soft" } });
  });

  it("counts empty elements when at most one is expected", async () => {
    const { generated } = await generateModel(WRAPPERS);
    expect(() =>
      generated.fn("parseBox")(`<box><alt/><num>1</num></box>`, adapter, ABSENT),
    ).toThrow("expected at most one of <alt>, <num>, <soft>, <str>, found 2");
    const parseGauge = (await generateModel(GAUGE)).generated.fn("parseGauge");
    expect(() => parseGauge(`<gauge><count/><count>1</count></gauge>`, adapter, ABSENT)).toThrow(
      "expected at most one <count>, found 2",
    );
  });
});

describe("@xmlAny", () => {
  it("collects only the children that no other property reads", async () => {
    const { generated } = await generateModel(`
      import type { XmlNode } from "@xmlez/adapter";
      /** @xmlRoot */
      export interface Box {
        label: string;
        /** @xmlAny */
        rest?: XmlNode[];
      }
    `);
    const parseBox = generated.fn("parseBox");
    expect(parseBox(`<Box><x/><label>L</label>tail</Box>`, adapter)).toEqual({
      label: "L",
      rest: [{ x: [] }, { "#text": "tail" }],
    });
    expect(parseBox(`<Box><label>L</label></Box>`, adapter)).toEqual({ label: "L" });
  });

  it("leaves out the whitespace between elements that other properties read", async () => {
    const { generated } = await generateModel(`
      import type { XmlNode } from "@xmlez/adapter";
      /** @xmlRoot */
      export interface Box {
        label: string[];
        /** @xmlAny */
        rest?: XmlNode[];
      }
    `);
    const parseBox = generated.fn("parseBox");
    const buildBox = generated.fn("buildBox");
    const formatted = `<Box>\n  <label>A</label>\n  <label>B</label>\n</Box>`;
    expect(parseBox(formatted, adapter)).toEqual({ label: ["A", "B"] });
    const box = parseBox(`<Box>\n  <label>A</label>\n  <x/>\n  <y/> tail\n</Box>`, adapter);
    expect(box).toEqual({ label: ["A"], rest: [{ x: [] }, { y: [] }, { "#text": " tail\n" }] });
    expect(parseBox(buildBox(box, adapter), adapter)).toEqual(box);
  });

  it("keeps whitespace when no other property reads elements", async () => {
    const { generated } = await generateModel(`
      import type { XmlNode } from "@xmlez/adapter";
      /** @xmlRoot */
      export interface Para {
        /** @xmlAttribute */
        id?: string;
        /** @xmlAny */
        content?: XmlNode[];
      }
    `);
    expect(generated.fn("parsePara")(`<Para><b>a</b> <i>b</i></Para>`, adapter)).toEqual({
      content: [{ b: [{ "#text": "a" }] }, { "#text": " " }, { i: [{ "#text": "b" }] }],
    });
  });
});

describe("@xmlAny beside an xsi:type union", () => {
  const SKETCH = `
import type { XmlNode } from "@xmlez/adapter";

/** @xmlRoot sketch */
export interface Sketch {
  title?: string;
  shape?: Round | Flat;
  /** @xmlElement part */
  parts?: (Round | Flat)[];
  /** @xmlAny */
  extra?: XmlNode[];
}

export interface Round {
  /** @xmlType */
  type?: "Round";
}

export interface Flat {
  /** @xmlType */
  type: "Flat";
}
`;

  const PLAN = `
import type { XmlNode } from "@xmlez/adapter";

/**
 * @xmlRoot plan
 * @xmlNamespace urn:p p
 */
export interface Plan {
  shape?: Curved | Straight;
  /** @xmlAny */
  extra?: XmlNode[];
}

/** @xmlNamespace urn:p p */
export interface Curved {
  /** @xmlType */
  type?: "Curved";
}

/** @xmlNamespace urn:p p */
export interface Straight {
  /** @xmlType */
  type: "Straight";
}
`;

  const SKETCH_XML =
    `<sketch xmlns:xsi="${XSI}"><title>T</title><shape xsi:type="Flat"/>` +
    `<part/><part xsi:type="Flat"/><other/></sketch>`;

  it("does not keep the union's elements as raw content", async () => {
    const { project, generated } = await generateModel(SKETCH);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    expect(generated.fn("parseSketch")(SKETCH_XML, adapter)).toEqual({
      title: "T",
      shape: { type: "Flat" },
      parts: [{}, { type: "Flat" }],
      extra: [{ other: [] }],
    });
  });

  it("writes the union's elements once after a read", async () => {
    const { generated } = await generateModel(SKETCH);
    const value = generated.fn("parseSketch")(SKETCH_XML, adapter);
    expect(generated.fn("buildSketch")(value, adapter)).toBe(SKETCH_XML);
  });

  it("matches the union's element by namespace", async () => {
    const parsePlan = (await generateModel(PLAN)).generated.fn("parsePlan");
    expect(
      parsePlan(
        `<a:plan xmlns:a="urn:p" xmlns:xsi="${XSI}"><a:shape xsi:type="a:Straight"/><shape/><a:other/></a:plan>`,
        adapter,
      ),
    ).toEqual({
      shape: { type: "Straight" },
      // <shape> in no namespace is not the union's element.
      extra: [{ shape: [] }, { "a:other": [], ":@": { "@_xmlns:a": "urn:p" } }],
    });
  });
});

describe("@xmlAny content from other namespaces", () => {
  // Neither type has an @xmlAnyAttribute property, so nothing else carries declarations along.
  const ENVELOPE = `
    import type { XmlNode } from "@xmlez/adapter";
    /**
     * @xmlRoot envelope
     * @xmlNamespace urn:e e
     */
    export interface Envelope {
      /** @xmlNamespace urn:e e */
      data?: Data;
    }
    export interface Data {
      /** @xmlAny */
      content?: XmlNode[];
    }
  `;

  it("rejects an undeclared prefix with the namespace-aware adapter", () => {
    expect(() => domAdapter.parse(`<a><my:foo/></a>`)).toThrow();
  });

  it.each([
    [
      "an ancestor",
      `<envelope xmlns="urn:e" xmlns:my="urn:my"><data><my:foo>1</my:foo></data></envelope>`,
    ],
    [
      "the parent",
      `<envelope xmlns="urn:e"><data xmlns:my="urn:my"><my:foo>1</my:foo></data></envelope>`,
    ],
  ])("copies a prefix's declaration from %s onto the raw node", async (_where, xml) => {
    const { generated } = await generateModel(ENVELOPE);
    const parseEnvelope = generated.fn("parseEnvelope");
    const envelope = parseEnvelope(xml, domAdapter);
    expect(envelope).toEqual({
      data: { content: [{ "my:foo": [{ "#text": "1" }], ":@": { "@_xmlns:my": "urn:my" } }] },
    });
    const built = generated.fn("buildEnvelope")(envelope, domAdapter);
    expect(built).toBe(
      `<e:envelope xmlns:e="urn:e"><e:data><my:foo xmlns:my="urn:my">1</my:foo></e:data></e:envelope>`,
    );
    expect(parseEnvelope(built, domAdapter)).toEqual(envelope);
  });

  it("copies the default namespace onto an unprefixed raw node", async () => {
    const { generated } = await generateModel(ENVELOPE);
    const parseEnvelope = generated.fn("parseEnvelope");
    const envelope = parseEnvelope(
      `<envelope xmlns="urn:e"><data><foo><bar/></foo></data></envelope>`,
      domAdapter,
    );
    expect(envelope).toEqual({
      data: { content: [{ foo: [{ bar: [] }], ":@": { "@_xmlns": "urn:e" } }] },
    });
    const built = generated.fn("buildEnvelope")(envelope, domAdapter);
    expect(built).toBe(
      `<e:envelope xmlns:e="urn:e"><e:data><foo xmlns="urn:e"><bar/></foo></e:data></e:envelope>`,
    );
    expect(parseEnvelope(built, domAdapter)).toEqual(envelope);
  });

  it("copies the declarations for the prefixes of attributes and of descendants", async () => {
    const { generated } = await generateModel(ENVELOPE);
    const parseEnvelope = generated.fn("parseEnvelope");
    const envelope = parseEnvelope(
      `<e:envelope xmlns:e="urn:e" xmlns:a="urn:a" xmlns:b="urn:b" xmlns:unused="urn:unused">` +
        `<e:data><foo a:id="1" plain="2"><b:bar/></foo></e:data></e:envelope>`,
      domAdapter,
    );
    expect(envelope).toEqual({
      data: {
        content: [
          {
            foo: [{ "b:bar": [] }],
            ":@": {
              "@_xmlns:a": "urn:a",
              "@_xmlns:b": "urn:b",
              "@_a:id": "1",
              "@_plain": "2",
            },
          },
        ],
      },
    });
    const built = generated.fn("buildEnvelope")(envelope, domAdapter);
    expect(parseEnvelope(built, domAdapter)).toEqual(envelope);
  });

  it("leaves alone a raw node that needs no declaration from outside", async () => {
    const { generated } = await generateModel(ENVELOPE);
    const xml =
      `<e:envelope xmlns:e="urn:e" xmlns:my="urn:other"><e:data>` +
      `<my:foo xmlns:my="urn:my" xml:lang="en"><my:bar/></my:foo>` +
      `<plain><inner xmlns:n="urn:n"><n:deep n:a="1"/></inner></plain>` +
      `</e:data></e:envelope>`;
    expect(generated.fn("parseEnvelope")(xml, domAdapter)).toEqual({
      data: {
        content: [
          {
            "my:foo": [{ "my:bar": [] }],
            ":@": { "@_xmlns:my": "urn:my", "@_xml:lang": "en" },
          },
          {
            plain: [
              {
                inner: [{ "n:deep": [], ":@": { "@_n:a": "1" } }],
                ":@": { "@_xmlns:n": "urn:n" },
              },
            ],
          },
        ],
      },
    });
  });

  it("copies a declaration that a descendant makes too late for the raw node itself", async () => {
    const { generated } = await generateModel(ENVELOPE);
    const parseEnvelope = generated.fn("parseEnvelope");
    const envelope = parseEnvelope(
      `<e:envelope xmlns:e="urn:e" xmlns:my="urn:my"><e:data>` +
        `<my:foo><my:bar xmlns:my="urn:inner"/></my:foo></e:data></e:envelope>`,
      domAdapter,
    );
    expect(envelope).toEqual({
      data: {
        content: [
          {
            "my:foo": [{ "my:bar": [], ":@": { "@_xmlns:my": "urn:inner" } }],
            ":@": { "@_xmlns:my": "urn:my" },
          },
        ],
      },
    });
  });
});

describe("diagnostics for the new tags", () => {
  const types = `
    import type { XmlNode } from "@xmlez/adapter";
    export interface A {
      /** @xmlKind */
      kind: "a";
    }
    export interface B {
      /** @xmlKind */
      kind: "b";
    }
    export interface A2 {
      /** @xmlKind */
      kind: "a";
    }
    export interface NoKind { x: string; }
    export interface OtherKind {
      /** @xmlKind */
      type: "o";
    }
  `;

  it.each([
    ["items: (A | NoKind)[];", "Every member of a union must have an @xmlKind property"],
    ["items: (A | A2)[];", `Union members share the @xmlKind "a"`],
    ["items: (A | OtherKind)[];", "Union members must use the same @xmlKind property"],
    [
      "/** @xmlElement x */ items: (A | B)[];",
      "Element names of union members come from @xmlKind; remove the name from @xmlElement",
    ],
    ["/** @xmlKind */ kind: string;", "@xmlKind requires a single string literal type"],
    ["/** @xmlAny */ rest: string[];", "@xmlAny requires an XmlNode[] type"],
    [
      "/** @xmlAnyAttribute */ rest: Record<string, number>;",
      "@xmlAnyAttribute requires a Record<string, string> type",
    ],
    ["a: A; items: (A | B)[];", `Duplicate element name "a"`],
  ])("reports %s", async (members, message) => {
    const messages = await diagnose(
      `${types}\n/** @xmlRoot */\nexport interface Root {\n${members.replaceAll("; ", ";\n")}\n}`,
    );
    expect(messages).toContain(message);
  });

  it.each([
    ["@xmlNamespace urn:x", "@xmlNamespace requires a namespace URI and a prefix"],
    ["@xmlNamespace urn:x 1bad", `Invalid namespace prefix "1bad"`],
  ])("reports %s", async (tag, message) => {
    expect(
      await diagnose(`/**\n * @xmlRoot\n * ${tag}\n */\nexport interface Root { a: string }`),
    ).toContain(message);
  });

  it("reports prefixed names in a namespaced type", async () => {
    expect(
      await diagnose(
        `/**\n * @xmlRoot\n * @xmlNamespace urn:x x\n */\nexport interface Root {\n  /** @xmlElement p:a */\n  a: string;\n}`,
      ),
    ).toContain(`Prefixed name "p:a" cannot be used in a namespace`);
  });

  it("reports invalid @xmlNamespace tags on properties", async () => {
    expect(
      await diagnose(`
/** @xmlRoot a */
export interface A {
  /** @xmlNamespace urn:only */
  b: string;
  /**
   * @xmlText
   * @xmlNamespace urn:x x
   */
  c: string;
  /** @xmlNamespace urn:y y */
  "y:d": string;
  /** @xmlNamespace urn:z a */
  e: string;
}`),
    ).toEqual([
      "@xmlNamespace requires a namespace URI and a prefix",
      "@xmlNamespace applies to elements and attributes only",
      'Prefixed name "y:d" cannot be used in a namespace',
    ]);
  });

  it("reports a prefix bound by a type and a property to different namespaces", async () => {
    expect(
      await diagnose(`
/**
 * @xmlRoot a
 * @xmlNamespace urn:one p
 */
export interface A {
  /** @xmlNamespace urn:two p */
  b: string;
}`),
    ).toEqual(['Prefix "p" is bound to both "urn:one" and "urn:two"']);
  });

  it("reports one prefix bound to two namespaces", async () => {
    expect(
      await diagnose(`
        /**
         * @xmlRoot
         * @xmlNamespace urn:one x
         */
        export interface Root {
          child: Child;
        }
        /** @xmlNamespace urn:two x */
        export interface Child { a: string }
      `),
    ).toContain(`Prefix "x" is bound to both "urn:one" and "urn:two"`);
  });
});

describe("names outside ASCII", () => {
  const CAFE = `
/** @xmlRoot café */
export interface Cafe {
  /** @xmlAttribute größe */
  size: string;
  /** @xmlElement 名前 */
  name: string;
  /** @xmlElement straße-nr.1 */
  street?: number;
}
`;

  it("reads and writes elements and attributes with Unicode names", async () => {
    const { result, generated } = await generateModel(CAFE);
    expect(result.diagnostics).toEqual([]);
    const xml = `<café größe="L"><名前>Zum Bären</名前><straße-nr.1>7</straße-nr.1></café>`;
    const cafe = generated.fn("parseCafe")(xml, adapter);
    expect(cafe).toEqual({ size: "L", name: "Zum Bären", street: 7 });
    expect(generated.fn("buildCafe")(cafe, adapter)).toBe(xml);
  });

  it("names them in error paths", async () => {
    const parseCafe = (await generateModel(CAFE)).generated.fn("parseCafe");
    expect(() => parseCafe(`<café größe="L"/>`, adapter)).toThrow(
      "/café/名前: missing required value",
    );
  });
});

const NILLABLE = `
export interface Stamp {
  /** @xmlAttribute */
  by: string;
}

/**
 * @xmlRoot order
 * @xmlNamespace urn:o o
 */
export interface Order {
  note: string | null;
  count?: number | null;
  stamp: Stamp | null;
  /** @xmlElement line */
  lines: (string | null)[];
  plain: string;
}
`;

describe("xsi:nil", () => {
  it("reads an element with xsi:nil as null when its type allows null", async () => {
    const { project, generated } = await generateModel(NILLABLE);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const parseOrder = generated.fn("parseOrder");
    expect(
      parseOrder(
        `<o:order xmlns:o="urn:o" xmlns:i="${XSI}"><o:note i:nil="true"/><o:count i:nil="1"/><o:stamp by="x" i:nil=" true "/><o:line>a</o:line><o:line i:nil="true"/><o:plain i:nil="true"/></o:order>`,
        adapter,
      ),
    ).toEqual({ note: null, count: null, stamp: null, lines: ["a", null], plain: "" });
    expect(
      parseOrder(
        `<o:order xmlns:o="urn:o" xmlns:i="${XSI}"><o:note i:nil="false">n</o:note><o:stamp by="x"/><o:plain>p</o:plain></o:order>`,
        adapter,
      ),
    ).toEqual({ note: "n", stamp: { by: "x" }, lines: [], plain: "p" });
    expect(() =>
      parseOrder(`<o:order xmlns:o="urn:o"><o:stamp by="x"/><o:plain/></o:order>`, adapter),
    ).toThrow("/order/note: missing required value");
  });

  it("writes null as an empty element with xsi:nil", async () => {
    const { generated } = await generateModel(NILLABLE);
    const buildOrder = generated.fn("buildOrder");
    expect(
      buildOrder({ note: null, count: null, stamp: null, lines: ["a", null], plain: "p" }, adapter),
    ).toBe(
      `<o:order xmlns:o="urn:o" xmlns:xsi="${XSI}"><o:note xsi:nil="true"/><o:count xsi:nil="true"/><o:stamp xsi:nil="true"/><o:line>a</o:line><o:line xsi:nil="true"/><o:plain>p</o:plain></o:order>`,
    );
    expect(buildOrder({ note: "n", stamp: { by: "x" }, lines: [], plain: "p" }, adapter)).toBe(
      `<o:order xmlns:o="urn:o" xmlns:xsi="${XSI}"><o:note>n</o:note><o:stamp by="x"/><o:plain>p</o:plain></o:order>`,
    );
  });

  it("reads and writes null for xsi:type unions and token lists", async () => {
    const { project, generated } = await generateModel(`
export interface Cat {
  /** @xmlType */
  t?: "Cat";
}

export interface Lion {
  /** @xmlType */
  t: "Lion";
}

/** @xmlRoot zoo */
export interface Zoo {
  pet: Cat | Lion | null;
  cage?: (Cat | Lion | null)[];
  /** @xmlTokens */
  sizes?: number[] | null;
}`);
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const xml = `<zoo xmlns:xsi="${XSI}"><pet xsi:nil="true"/><cage xsi:type="Lion"/><cage xsi:nil="true"/><sizes xsi:nil="true"/></zoo>`;
    const zoo = { pet: null, cage: [{ t: "Lion" }, null], sizes: null };
    expect(generated.fn("parseZoo")(xml, adapter)).toEqual(zoo);
    expect(generated.fn("buildZoo")(zoo, adapter)).toBe(xml);
  });

  it("reports null where there is no element to carry xsi:nil", async () => {
    expect(
      await diagnose(`
export interface A {
  /** @xmlKind */
  k: "a";
}

export interface B {
  /** @xmlKind */
  k: "b";
}

/** @xmlRoot r */
export interface R {
  /** @xmlAttribute */
  attribute: string | null;
  /** @xmlText */
  text: string | null;
  /** @xmlList */
  list: string[] | null;
  choice: A | B | null;
  array: string[] | null;
  fine: (string | null)[];
}`),
    ).toEqual([
      "null (xsi:nil) is supported only for an element, or for the items of repeated elements",
      "null (xsi:nil) is supported only for an element, or for the items of repeated elements",
      "null (xsi:nil) is supported only for an element, or for the items of repeated elements",
      "null (xsi:nil) is supported only for an element, or for the items of repeated elements",
      "null (xsi:nil) is supported only for an element, or for the items of repeated elements",
    ]);
  });
});

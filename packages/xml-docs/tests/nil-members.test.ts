/** Unions of an element's type and one for the element with `xsi:nil`, without `@xmlKind`. */

import { createDomParserAdapter } from "@xmlez/adapter-domparser";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generateFromProgram } from "@xmlez/xml-docs";
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";

import { createTestProject } from "./helpers.js";

const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const TYPES = `
export interface Depth {
  /** @xmlAttribute */
  uom?: string;
  /** @xmlText */
  value: number;
}
export interface DepthNil {
  /** @xmlNil */
  nil: true;
  /** @xmlAttribute */
  uom?: string;
  /** @xmlAttribute */
  nilReason?: string;
}
export interface DeepTyped {
  /** @xmlType */
  xsiType: "Deep";
  /** @xmlText */
  value: number;
}
export interface DepthDefault {
  /** @xmlType */
  xsiType?: "Depth";
  /** @xmlText */
  value: number;
}
`;
const rootOf = (property: string): string =>
  `${TYPES}/** @xmlRoot r */\nexport interface R {\n  ${property}\n}\n`;

async function generated(source: string) {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  await project.write("model.xml.ts", code);
  return { project, messages: diagnostics.map(({ message }) => message) };
}

async function parserOf(source: string, reader = adapter) {
  const { project, messages } = await generated(source);
  expect(messages).toEqual([]);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return (xml: string, options?: object) => {
    const value = module.fn("parseR")(xml, reader, options);
    return { value, xml: String(module.fn("buildR")(value, reader)) };
  };
}

const NIL = '<d xsi:nil="true" uom="M" nilReason="unknown"/>';
const nil = { nil: true, uom: "M", nilReason: "unknown" };

const sorted = (xml: string) => xml.split(/[\s/<>]+/).toSorted();

describe("an element with a nil member", () => {
  it.each([
    ["a required element", "d: Depth | DepthNil;", [NIL, '<d uom="M">1</d>']],
    ["an optional element", "d?: Depth | DepthNil;", ["", NIL, "<d>1</d>"]],
    ["the nil member first", "d: DepthNil | Depth;", [NIL, "<d>1</d>"]],
    ["a repeated element", "d: (Depth | DepthNil)[];", ["", `${NIL}<d>1</d>${NIL}`]],
    [
      "types told apart by xsi:type",
      "d?: DepthDefault | DeepTyped | DepthNil;",
      ["", NIL, "<d>1</d>", '<d xsi:type="Deep">1</d>'],
    ],
    [
      "repeated types told apart by xsi:type",
      "d: (DepthDefault | DeepTyped | DepthNil)[];",
      [`<d>1</d>${NIL}<d xsi:type="Deep">1</d>`],
    ],
  ])("round-trips: %s", async (_, property, contents) => {
    const read = await parserOf(rootOf(property));
    for (const content of contents) {
      const reports: unknown[] = [];
      const once = read(`<r ${XSI}>${content}</r>`, { onReport: (r: unknown) => reports.push(r) });
      expect(reports).toEqual([]);
      const twice = read(once.xml);
      expect(twice.value).toEqual(once.value);
      const inner = once.xml.replace(/^<r[^>]*>|<\/r>$|^<r[^>]*\/>$/g, "");
      expect(sorted(inner)).toEqual(sorted(content));
    }
  });

  it("is read as the nil type", async () => {
    const read = await parserOf(rootOf("d: Depth | DepthNil;"));
    expect(read(`<r ${XSI}>${NIL}</r>`).value).toEqual({ d: nil });
    expect(read(`<r ${XSI}><d xsi:nil="false">1</d></r>`).value).toEqual({ d: { value: 1 } });
  });

  it("leaves empty elements out with emptyScalars, but not nil ones", async () => {
    const read = await parserOf(rootOf("d: (Depth | DepthNil)[];"));
    const { value } = read(`<r ${XSI}><d/>${NIL}<d>1</d></r>`, { emptyScalars: "absent" });
    expect(value).toEqual({ d: [nil, { value: 1 }] });
  });

  it.each([
    ["d: Depth | DepthNil | null;", "cannot have null"],
    ["d: Clash | DepthNil;", 'may have the property "nil"'],
    ["d: DepthNil;", "@xmlNil requires"],
    ["d: Depth | DepthNil; e: DepthNil;", "@xmlNil requires"],
    ["d: Depth | DepthNil | OtherNil;", "must have an @xmlKind"],
    ["d: Depth | DeepTyped | DepthNil;", "must have an @xmlKind"],
  ])("is refused: %s", async (property, message) => {
    const source = `${rootOf(property)}export interface Clash {\n  nil?: string;\n}\nexport interface OtherNil {\n  /** @xmlNil */\n  nil: true;\n}\n`;
    expect((await generated(source)).messages.join("\n")).toContain(message);
  });
});

const countOf = (xml: string): number => [...xml.matchAll(/:nil=/g)].length;

describe("a nil type with @xmlAnyAttribute", () => {
  const NAMESPACE = "http://www.w3.org/2001/XMLSchema-instance";
  const REST = "/** @xmlAnyAttribute */\n  rest?: Record<string, string>;";
  const OPEN = `
export interface Open {
  /** @xmlText */
  value: string;
  ${REST}
}
export interface OpenNil {
  /** @xmlNil */
  nil: true;
  ${REST}
}
`;
  const KINDS = `
export interface Item {
  /** @xmlKind */
  kind: "e";
  /** @xmlText */
  value: string;
}
export interface ItemNil {
  /** @xmlKind */
  kind: "e";
  /** @xmlNil */
  nil: true;
  ${REST}
}
`;
  const UNIONS = [
    { name: "without @xmlKind", source: `${OPEN}${rootOf("e: Open | OpenNil;")}`, kind: {} },
    {
      name: "with @xmlKind",
      source: `${KINDS}${rootOf("e: Item | ItemNil;")}`,
      kind: { kind: "e" },
    },
  ];

  it.each(UNIONS)("has xsi:nil only as nil, with any prefix, in a union $name", async (union) => {
    for (const reader of [adapter, createDomParserAdapter({ DOMParser })]) {
      const parse = await parserOf(union.source, reader);
      for (const prefix of ["xsi", "i"]) {
        const read = (element: string) => parse(`<r xmlns:${prefix}="${NAMESPACE}">${element}</r>`);
        // Without the declaration of the prefix too, which only xsi:nil needed.
        const alone = read(`<e ${prefix}:nil="true"/>`);
        expect(alone.value).toEqual({ e: { ...union.kind, nil: true } });
        expect(alone.xml).toContain('<e xsi:nil="true"/>');

        const more = read(`<e ${prefix}:nil="1" u="1"/>`);
        expect(more.value).toEqual({ e: { ...union.kind, nil: true, rest: { u: "1" } } });
        expect(more.xml).toContain('<e xsi:nil="true" u="1"/>');
      }
    }
  });

  it.each(UNIONS)("keeps a declaration on the element itself in a union $name", async (union) => {
    const parse = await parserOf(union.source);
    const { value, xml } = parse(`<r><e xmlns:i="${NAMESPACE}" i:nil="true"/></r>`);
    expect(value).toEqual({ e: { ...union.kind, nil: true, rest: { "xmlns:i": NAMESPACE } } });
    expect(countOf(xml)).toBe(1);
    expect(parse(xml).value).toEqual(value);
  });

  it("keeps the other attributes, also those of the namespace of xsi:nil", async () => {
    const parse = await parserOf(UNIONS[0]?.source ?? "");
    const { value, xml } = parse(
      `<r xmlns:i="${NAMESPACE}" xmlns:p="urn:p"><e i:nil="true" i:type="T" p:nil="a" nil="b"/></r>`,
    );
    expect(value).toEqual({
      e: {
        nil: true,
        rest: {
          "i:type": "T",
          "p:nil": "a",
          nil: "b",
          "xmlns:i": NAMESPACE,
          "xmlns:p": "urn:p",
        },
      },
    });
    expect(xml).not.toContain(" i:nil");
    expect(parse(xml).value).toEqual(value);
  });

  it("knows xsi:nil by an alias of its namespace", async () => {
    const parse = await parserOf(UNIONS[0]?.source ?? "");
    const options = { namespaceAliases: { "urn:old": NAMESPACE } };
    const { value } = parse('<r xmlns:o="urn:old"><e o:nil="true"/></r>', options);
    expect(value).toEqual({ e: { nil: true } });
  });

  it("leaves xsi:nil=false with a type that is not nil", async () => {
    const parse = await parserOf(UNIONS[0]?.source ?? "");
    const { value, xml } = parse(`<r ${XSI}><e xsi:nil="false">a</e></r>`);
    expect(value).toMatchObject({ e: { value: "a", rest: { "xsi:nil": "false" } } });
    expect(xml).toContain('xsi:nil="false"');
  });

  it("writes xsi:nil=true for a nil type that is a root itself", async () => {
    const root = `${OPEN}${rootOf("e: Open | OpenNil;")}`.replace(
      "export interface OpenNil",
      "/** @xmlRoot n */\nexport interface OpenNil",
    );
    const { project, messages } = await generated(root);
    expect(messages).toEqual([]);
    const module = await project.load("model.xml.ts");
    const value = module.fn("parseOpenNil")(
      `<n xmlns:i="${NAMESPACE}" i:nil="false" u="1"/>`,
      adapter,
    );
    expect(value).toEqual({ nil: true, rest: { u: "1", "xmlns:i": NAMESPACE } });
    const xml = String(module.fn("buildOpenNil")(value, adapter));
    expect(xml).toContain('xsi:nil="true"');
    expect(countOf(xml)).toBe(1);
  });
});

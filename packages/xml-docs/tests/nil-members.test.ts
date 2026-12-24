/** Unions of an element's type and one for the element with `xsi:nil`, without `@xmlKind`. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generateFromProgram } from "@xmlez/xml-docs";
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

async function parserOf(source: string) {
  const { project, messages } = await generated(source);
  expect(messages).toEqual([]);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return (xml: string, options?: object) => {
    const value = module.fn("parseR")(xml, adapter, options);
    return { value, xml: String(module.fn("buildR")(value, adapter)) };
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

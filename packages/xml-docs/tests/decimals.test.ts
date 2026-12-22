/** Decimals that keep their digits: a `string` with `@xmlDecimal`. */

import type { XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const MODEL = `
/** @xmlRoot r */
export interface R {
  /** @xmlAttribute @xmlDecimal */
  attribute?: string;
  /** @xmlAttribute @xmlDecimal */
  list?: string[];
  /** @xmlDecimal */
  element?: string;
  /** @xmlDecimal */
  repeated?: string[];
  /** @xmlTokens @xmlDecimal */
  tokens?: string[];
  /** @xmlList @xmlDecimal */
  wrapped?: string[];
  /** @xmlDecimal */
  nil?: string | null;
  text?: Text;
  needed?: Needed;
  plain?: string;
}
export interface Text {
  /** @xmlText @xmlDecimal */
  value: string;
}
export interface Needed {
  /**
   * @xmlDecimal
   * @default "1.50"
   */
  good: string;
  /**
   * @xmlDecimal
   * @default "abc"
   */
  bad: string;
}
`;

async function generated(source: string) {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  return { project, code, messages: diagnostics.map(({ message }) => message) };
}

let parse: (xml: string, options?: object) => unknown;
let build: (value: unknown) => string;

beforeAll(async () => {
  const { project, code, messages } = await generated(MODEL);
  expect(messages).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  parse = (xml, options) => module.fn("parseR")(xml, adapter, options);
  build = (value) => String(module.fn("buildR")(value, adapter)).replace(/ xmlns:xsi="[^"]*"/, "");
}, 60_000);

/** The places a decimal can be in: its document, the value it is read as, and its path. */
const PLACES: readonly (readonly [
  label: string,
  xml: (text: string) => string,
  value: (item: string) => object,
  path: string,
])[] = [
  ["an attribute", (t) => `<r attribute="${t}"/>`, (v) => ({ attribute: v }), "/r/@attribute"],
  ["a list", (t) => `<r list="1 ${t}"/>`, (v) => ({ list: ["1", v] }), "/r/@list[1]"],
  ["an element", (t) => `<r><element>${t}</element></r>`, (v) => ({ element: v }), "/r/element"],
  [
    "a repeated element",
    (t) => `<r><repeated>${t}</repeated></r>`,
    (v) => ({ repeated: [v] }),
    "/r/repeated[0]",
  ],
  [
    "@xmlTokens",
    (t) => `<r><tokens>1 ${t}</tokens></r>`,
    (v) => ({ tokens: ["1", v] }),
    "/r/tokens[1]",
  ],
  [
    "@xmlList",
    (t) => `<r><wrapped><item>${t}</item></wrapped></r>`,
    (v) => ({ wrapped: [v] }),
    "/r/wrapped/item[0]",
  ],
  ["an element beside null", (t) => `<r><nil>${t}</nil></r>`, (v) => ({ nil: v }), "/r/nil"],
  ["text", (t) => `<r><text>${t}</text></r>`, (v) => ({ text: { value: v } }), "/r/text"],
];

describe.each(PLACES)("@xmlDecimal in %s", (_label, xml, value, path) => {
  it.each(["1.50", "-0.0", "+5", "007", "1.", ".5", "1234567890.12345678901234567890"])(
    "keeps %s as it is written",
    (text) => {
      expect(parse(xml(text))).toEqual(value(text));
      expect(build(value(text))).toBe(xml(text));
    },
  );

  it.each(["1e3", "abc", "INF", "NaN", "0x10", ".", "-", "1,5", "1.2.3", "\u00A05"])(
    "rejects %s",
    (text) => {
      expect(() => parse(xml(text))).toThrow(`${path}: expected a decimal, got "${text}"`);
    },
  );
});

describe("@xmlDecimal", () => {
  it("leaves out the white space around a value", () => {
    expect(parse("<r><element>\n 1.50\t</element></r>")).toEqual({ element: "1.50" });
  });

  it("rejects an empty value, unless the options say otherwise", () => {
    expect(() => parse("<r><element/></r>")).toThrow('/r/element: expected a decimal, got ""');
    expect(parse("<r><element> </element></r>", { emptyScalars: "absent" })).toEqual({});
    // A plain string can be empty.
    expect(parse("<r><plain/></r>", { emptyScalars: "absent" })).toEqual({ plain: "" });
  });

  it("does not take long to reject a long text", () => {
    const text = `${"1".repeat(100_000)}x`;
    expect(() => parse(`<r><element>${text}</element></r>`)).toThrow("expected a decimal");
  });

  it("is left out with errors: report, or gets a default that is a decimal", () => {
    const reports: string[] = [];
    const onReport = ({ reason, path }: XmlReadReport): number => reports.push(`${reason} ${path}`);
    const options = { errors: "report", onReport };
    expect(
      parse("<r><element>x</element><needed><good>x</good><bad>2</bad></needed></r>", options),
    ).toEqual({ needed: { good: "1.50", bad: "2" } });
    expect(parse("<r><needed><good>1</good></needed></r>", options)).toEqual({});
    expect(reports).toEqual([
      "invalid /r/element",
      "defaultUsed /r/needed/good",
      "invalid /r/needed",
    ]);
  });

  it.each([
    "/** @xmlDecimal */ n: number;",
    "/** @xmlDecimal */ n: bigint;",
    "/** @xmlDecimal */ n: boolean;",
    '/** @xmlDecimal */ n: "1.0" | "2.0";',
    "/** @xmlDecimal */ n: Other;",
    "/** @xmlDecimal @xmlAttribute */ n: number[];",
  ])("requires a string: %s", async (property) => {
    const { messages } = await generated(
      `export interface Other { a: string }\n/** @xmlRoot r */\nexport interface R {\n${property}\n}`,
    );
    expect(messages).toContain("@xmlDecimal requires a string or an array of strings");
  });

  it("cannot be used with @xmlInteger", async () => {
    const { messages } = await generated(
      "/** @xmlRoot r */\nexport interface R {\n/** @xmlDecimal @xmlInteger */ n: string;\n}",
    );
    expect(messages).toEqual([
      "@xmlInteger requires a number, an array of numbers, or numbers with string literals",
    ]);
  });
});

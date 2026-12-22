/** The forms of numbers in XML Schema, where they differ from those of JavaScript. */

import type { XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const MODEL = `
/** @xmlRoot r */
export interface R {
  /** @xmlAttribute */
  attribute?: number;
  /** @xmlAttribute */
  list?: number[];
  element?: number;
  repeated?: number[];
  nil?: number | null;
  text?: Text;
  literal?: number | "auto" | "INF";
  other?: number | "auto";
  /** @xmlInteger */
  integer?: number;
  /** @xmlInteger */
  integerOrAll?: number | "all";
}
export interface Text {
  /** @xmlText */
  value: number;
}
`;

let parse: (xml: string, options?: object) => unknown;
let build: (value: unknown) => string;

beforeAll(async () => {
  const project = await createTestProject({ "model.ts": MODEL });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  parse = (xml, options) => module.fn("parseR")(xml, adapter, options);
  build = (value) => String(module.fn("buildR")(value, adapter)).replace(/ xmlns:xsi="[^"]*"/, "");
}, 60_000);

/** The places a number can be in: its document, and the value it is read as. */
const PLACES: readonly (readonly [
  label: string,
  xml: (text: string) => string,
  value: (item: number) => object,
])[] = [
  ["an attribute", (text) => `<r attribute="${text}"/>`, (attribute) => ({ attribute })],
  ["a list", (text) => `<r list="1 ${text}"/>`, (item) => ({ list: [1, item] })],
  ["an element", (text) => `<r><element>${text}</element></r>`, (element) => ({ element })],
  [
    "a repeated element",
    (text) => `<r><repeated>${text}</repeated></r>`,
    (item) => ({ repeated: [item] }),
  ],
  ["text", (text) => `<r><text>${text}</text></r>`, (value) => ({ text: { value } })],
  ["a union with a literal", (text) => `<r><other>${text}</other></r>`, (other) => ({ other })],
];

/** A number and the text it is written as. */
const WRITTEN: readonly (readonly [value: number, text: string])[] = [
  [Infinity, "INF"],
  [-Infinity, "-INF"],
  [NaN, "NaN"],
  [1e-7, "0.0000001"],
  [-1.5e-7, "-0.00000015"],
  [1.4471523800659e-13, "0.00000000000014471523800659"],
  [1e21, "1000000000000000000000"],
  [-1.2345e25, "-12345000000000000000000000"],
  [1e23, "100000000000000000000000"],
  [5e-324, `0.${"0".repeat(323)}5`],
  [1.7976931348623157e308, `17976931348623157${"0".repeat(292)}`],
  [0.000001, "0.000001"],
  [123456789.125, "123456789.125"],
  [0, "0"],
  [-3, "-3"],
];

describe.each(PLACES)("a number in %s", (_label, xml, value) => {
  it.each(WRITTEN)("is written and read again: %d", (number, text) => {
    expect(build(value(number))).toBe(xml(text));
    expect(parse(xml(text))).toEqual(value(number));
  });

  it.each(["Infinity", "-Infinity", "0x10", "0b1", "0o7", "inf", "nan", "-NaN", "1e", ".", "1_0"])(
    "is not %s",
    (text) => {
      expect(() => parse(xml(text))).toThrow(/expected a number/);
    },
  );

  it.each([
    ["1.", 1],
    [".5", 0.5],
    ["+1.50", 1.5],
    ["1E+3", 1000],
    ["-1e-3", -0.001],
    ["007", 7],
    ["+INF", Infinity],
    ["1e400", Infinity],
  ])("can be %s", (text, number) => {
    expect(parse(xml(text))).toEqual(value(number));
  });
});

describe("a number", () => {
  it("can have white space around it", () => {
    expect(parse("<r><element>\n INF\t</element></r>")).toEqual({ element: Infinity });
    expect(parse("<r><element> 5 </element></r>")).toEqual({ element: 5 });
  });

  it("can be beside null", () => {
    expect(build({ nil: 1e-7 })).toContain("<nil>0.0000001</nil>");
    expect(parse("<r><nil>-INF</nil></r>")).toEqual({ nil: -Infinity });
  });

  it("is a literal first, where the type has it", () => {
    expect(parse("<r><literal>INF</literal></r>")).toEqual({ literal: "INF" });
    expect(parse("<r><literal>-INF</literal></r>")).toEqual({ literal: -Infinity });
    expect(build({ literal: "auto" })).toBe("<r><literal>auto</literal></r>");
  });

  it("is left out in a form that is not valid, with errors: report", () => {
    const reports: XmlReadReport[] = [];
    const onReport = (report: XmlReadReport): number => reports.push(report);
    const xml = "<r><element>0x10</element><integer>INF</integer></r>";
    expect(parse(xml, { errors: "report", onReport })).toEqual({});
    expect(reports.map(({ path }) => path)).toEqual(["/r/element", "/r/integer"]);
  });
});

describe("a number with @xmlInteger", () => {
  it.each(["INF", "-INF", "+INF", "NaN"])("is not %s", (text) => {
    for (const name of ["integer", "integerOrAll"]) {
      for (const options of [{}, { inexactIntegers: "round" }]) {
        expect(() => parse(`<r><${name}>${text}</${name}></r>`, options)).toThrow(
          `/r/${name}: expected a finite number, got "${text}"`,
        );
      }
    }
  });

  it("is not too large for a number, also with an exponent", () => {
    expect(() => parse("<r><integer>1e400</integer></r>")).toThrow(
      "/r/integer: 1e400 cannot be read exactly as a number",
    );
  });

  it("is written without an exponent, also when it is not an integer", () => {
    expect(build({ integer: 1e21 })).toBe("<r><integer>1000000000000000000000</integer></r>");
    expect(build({ integer: 1e-7 })).toBe("<r><integer>0.0000001</integer></r>");
    expect(build({ integerOrAll: "all" })).toBe("<r><integerOrAll>all</integerOrAll></r>");
  });
});

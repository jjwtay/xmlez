/** The read option `errors: "report"`: content that cannot be read is left out and reported. */

import { XmlDataError, type XmlReadOptions, type XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const MODEL = `
/** @xmlRoot order */
export interface Order {
  /** @xmlAttribute */
  id: string;
  /** @xmlAttribute */
  weight?: number;
  /** @xmlAttribute */
  sizes?: number[];
  note?: string;
  gift?: boolean;
  /** @default 7 */
  priority?: number;
  item?: Item[];
  mode?: A | B;
  shapes?: (S | T)[];
  text?: Mixed;
  /** @xmlList */
  codes: number[];
  price?: Price;
  size?: Small | Large;
  deep?: Outer;
}
export interface Item {
  sku: string;
  /** @default 1 */
  count: number;
}
export interface Outer {
  middle: Middle;
}
export interface Middle {
  inner: Inner;
}
export interface Inner {
  value: number;
}
export interface Price {
  /** @xmlAttribute */
  currency?: "EUR" | "USD";
  /**
   * @xmlText
   * @default 0
   */
  value: number;
}
export interface Mixed {
  content: (string | S)[];
}
export interface A {
  /** @xmlKind */
  kind: "a";
  /** @xmlText */
  value: number;
}
export interface B {
  /** @xmlKind */
  kind: "b";
  /** @xmlText */
  value: number;
}
export interface S {
  /** @xmlKind */
  kind: "s";
  /** @xmlAttribute */
  r: number;
}
export interface T {
  /** @xmlKind */
  kind: "t";
}
export interface Small {
  /** @xmlType */
  type: "Small";
}
export interface Large {
  /** @xmlType */
  type: "Large";
}
`;

const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';

type Parse = (xml: string, options?: object) => unknown;

/** Compiles the types and gives the function that parses the document `name`. */
async function parserOf(source: string, name: string): Promise<Parse> {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return (xml, options) => module.fn(name)(xml, adapter, options);
}

function reading(parse: Parse, xml: string, options: XmlReadOptions = {}) {
  const reports: XmlReadReport[] = [];
  const value = parse(xml, {
    ...options,
    errors: "report",
    onReport: (report: XmlReadReport) => reports.push(report),
  });
  return { value, reports };
}

const short = (reports: readonly XmlReadReport[]): readonly string[] =>
  reports.map(({ reason, path, message }) => `${reason} ${path} | ${message}`);

let parse: Parse;

beforeAll(async () => {
  parse = await parserOf(MODEL, "parseOrder");
}, 60_000);

const order = (content: string, attributes = 'id="1"'): string =>
  `<order ${attributes} ${XSI}>${content}</order>`;

/** What is in an order, the properties it is read as, and the reports. */
type Case = readonly [
  label: string,
  content: string,
  value: object,
  reports: readonly string[],
  options?: XmlReadOptions,
];

const CASES: readonly Case[] = [
  [
    "an optional value",
    "<gift>yes</gift>",
    {},
    ['invalid /order/gift | expected a boolean, got "yes"'],
  ],
  [
    "an optional value that has a default",
    "<priority>x</priority>",
    {},
    ['invalid /order/priority | expected a number, got "x"'],
  ],
  [
    "more elements than one",
    "<note>a</note><note>b</note><note>c</note>",
    { note: "a" },
    [
      "tooMany /order/note[1] | /order: expected at most one <note>, found 3",
      "tooMany /order/note[2] | /order: expected at most one <note>, found 3",
    ],
  ],
  [
    "bad ones before the first that can be read",
    "<gift>yes</gift><gift>true</gift><gift>x</gift>",
    { gift: true },
    [
      'invalid /order/gift[0] | expected a boolean, got "yes"',
      "tooMany /order/gift[2] | /order: expected at most one <gift>, found 3",
    ],
  ],
  [
    "an object without a required value",
    "<item><count>2</count></item><item><sku>a</sku><count>3</count></item>",
    { item: [{ sku: "a", count: 3 }] },
    ["invalid /order/item[0] | /order/item[0]/sku: missing required value"],
  ],
  [
    "a missing required value that has a default",
    "<item><sku>a</sku></item>",
    { item: [{ sku: "a", count: 1 }] },
    ["defaultUsed /order/item[0]/count | missing required value"],
  ],
  [
    "a bad required value that has a default",
    "<item><sku>a</sku><count>two</count></item>",
    { item: [{ sku: "a", count: 1 }] },
    ['defaultUsed /order/item[0]/count | expected a number, got "two"'],
  ],
  [
    "a bad required value before a good one",
    "<item><sku>a</sku><count>two</count><count>2</count></item>",
    { item: [{ sku: "a", count: 2 }] },
    ['invalid /order/item[0]/count[0] | expected a number, got "two"'],
  ],
  [
    "nothing in an object that is left out",
    "<item><zz/><count>x</count></item>",
    {},
    ["invalid /order/item[0] | /order/item[0]/sku: missing required value"],
  ],
  [
    "what an object that is kept left out",
    "<item><zz/><sku>a</sku><count>1</count></item>",
    { item: [{ sku: "a", count: 1 }] },
    ["unknownElement /order/item[0]/zz | unknown element"],
  ],
  [
    "a bad value three levels deep",
    "<deep><middle><inner><value>x</value></inner></middle></deep>",
    {},
    ['invalid /order/deep | /order/deep/middle/inner/value: expected a number, got "x"'],
  ],
  [
    "a missing value two levels deep",
    "<deep><middle/></deep>",
    {},
    ["invalid /order/deep | /order/deep/middle/inner: missing required value"],
  ],
  [
    "an element of a repeated union",
    '<s r="1"/><s r="x"/><t/>',
    { shapes: [{ kind: "s", r: 1 }, { kind: "t" }] },
    ['invalid /order/s[1] | /order/s[1]/@r: expected a number, got "x"'],
  ],
  [
    "an element in mixed content",
    '<text>a<s r="x"/>b</text>',
    { text: { content: ["a", "b"] } },
    ['invalid /order/text/s[0] | /order/text/s[0]/@r: expected a number, got "x"'],
  ],
  [
    "an item of a list",
    "<codes><item>1</item><item>x</item></codes>",
    { codes: [1] },
    ['invalid /order/codes/item[1] | expected a number, got "x"'],
  ],
  [
    "more elements of a union than one",
    "<b>1</b><a>2</a>",
    { mode: { kind: "b", value: 1 } },
    ["tooMany /order/a | /order: expected at most one of <a>, <b>, found 2"],
  ],
  [
    "the elements that are not preferred",
    "<b>1</b><a>2</a>",
    { mode: { kind: "a", value: 2 } },
    ["notPreferred /order/b | another element is preferred"],
    { preferElements: ["a"] },
  ],
  [
    "a preferred element that cannot be read, and uses another",
    "<b>1</b><a>x</a>",
    { mode: { kind: "b", value: 1 } },
    ['invalid /order/a | expected a number, got "x"'],
    { preferElements: ["a"] },
  ],
  [
    "an unknown xsi:type",
    '<size xsi:type="Medium"/>',
    {},
    ['invalid /order/size | unknown xsi:type "Medium"'],
  ],
  ["an empty value", "<gift/>", {}, ['invalid /order/gift | expected a boolean, got ""']],
  [
    "an empty value that emptyScalars reads as absent",
    "<gift/>",
    {},
    ["emptyValue /order/gift | no value"],
    { emptyScalars: "absent" },
  ],
  [
    "one report for an empty value that has a default",
    "<item><sku>a</sku><count/></item>",
    { item: [{ sku: "a", count: 1 }] },
    ["defaultUsed /order/item[0]/count | missing required value"],
    { emptyScalars: "absent" },
  ],
  [
    "an element whose text has a default, which is not used",
    "<price>foo</price>",
    {},
    ['invalid /order/price | expected a number, got "foo"'],
  ],
  [
    "an empty element whose text has a default",
    "<price/>",
    {},
    ['invalid /order/price | expected a number, got ""'],
  ],
  [
    "an optional attribute of an element that is kept",
    '<price currency="x">2</price>',
    { price: { value: 2 } },
    ['invalid /order/price/@currency | expected one of "EUR", "USD", got "x"'],
  ],
];

describe('errors: "report"', () => {
  it.each(
    CASES.map(([label, content, value, reports, options = {}]) => ({
      label,
      content,
      value,
      reports,
      options,
    })),
  )("leaves out and reports $label", ({ content, value, reports, options }) => {
    const result = reading(parse, order(content), options);
    expect(result.value).toEqual({ id: "1", codes: [], ...value });
    expect(short(result.reports)).toEqual(reports);
  });

  it("leaves out a list of values as a whole", () => {
    const { value, reports } = reading(parse, order("", 'id="1" sizes="1 two 3" weight="x"'));
    expect(value).toEqual({ id: "1", codes: [] });
    expect(short(reports).toSorted()).toEqual([
      'invalid /order/@sizes | /order/@sizes[1]: expected a number, got "two"',
      'invalid /order/@weight | expected a number, got "x"',
    ]);
  });

  it("rejects a document whose root cannot be read", () => {
    expect(() => reading(parse, order("", ""))).toThrow("/order/@id: missing required value");
    expect(() => reading(parse, "<other/>")).toThrow(XmlDataError);
    expect(() => reading(parse, "<order")).toThrow();
  });

  it("gives the name and the error", () => {
    const { reports } = reading(parse, order("<item/><note>a</note><note>b</note><zz/>"));
    const by = (reason: string): XmlReadReport | undefined =>
      reports.find((report) => report.reason === reason);
    expect(by("invalid")).toMatchObject({ name: "item" });
    expect(by("invalid")?.error).toBeInstanceOf(XmlDataError);
    expect(by("invalid")?.error).toMatchObject({
      path: "/order/item[0]/sku",
      reason: "missing required value",
    });
    expect(by("tooMany")).toMatchObject({ name: "note", error: { path: "/order" } });
    expect(by("unknownElement")).not.toHaveProperty("error");
  });

  it("needs a callback", () => {
    expect(() => parse(order(""), { errors: "report" })).toThrow(TypeError);
    expect(() => parse("<", { errors: "report" })).toThrow('errors: "report" needs onReport');
  });

  it("stops when the callback throws, also an XmlDataError", () => {
    const error = new XmlDataError("/", "enough");
    const onReport = (): never => {
      throw error;
    };
    expect(() => parse(order("<gift>x</gift>"), { errors: "report", onReport })).toThrow(error);
  });

  it("is an error without the option, as before", () => {
    const reports: XmlReadReport[] = [];
    const onReport = (report: XmlReadReport): number => reports.push(report);
    for (const options of [{}, { errors: "throw" }, { onReport }]) {
      expect(() => parse(order("<gift>yes</gift>"), options)).toThrow(XmlDataError);
      expect(() => parse(order("<note/><note/>"), options)).toThrow(XmlDataError);
      expect(() => parse(order("<item><sku>a</sku></item>"), options)).toThrow(XmlDataError);
    }
    expect(reports).toEqual([]);
  });

  it("reads a valid document as without the option", () => {
    const xml = order(
      '<note>a</note><item><sku>a</sku><count>2</count></item><a>1</a><s r="1"/><codes><item>1</item></codes>',
    );
    const { value, reports } = reading(parse, xml);
    expect(value).toEqual(parse(xml));
    expect(reports).toEqual([]);
  });
});

describe("a @default", () => {
  const cases: readonly (readonly [type: string, text: string, value: unknown])[] = [
    ["string", '"a b"', "a b"],
    ["number", "-1.5", -1.5],
    ["bigint", "9007199254740993", 9007199254740993n],
    ["boolean", "true", true],
    ['"a" | "b"', '"b"', "b"],
    ['number | "all"', '"all"', "all"],
    ['number | "all"', "3", 3],
    ["number[]", "[1,2]", [1, 2]],
    ["bigint[]", "[1,2]", [1n, 2n]],
    ["number | null", "3", 3],
    ["string", "a b", undefined],
    ["string", "1", undefined],
    ["number", '"1"', undefined],
    ["number", "one", undefined],
    ['"a" | "b"', '"c"', undefined],
    ["number[]", '[1,"x"]', undefined],
    ["number[]", "1", undefined],
  ];

  it.each(cases)("of the type %s: %s", async (type, text, value) => {
    const isList = type.endsWith("[]");
    const read = await parserOf(
      `/** @xmlRoot r */
export interface R {
  o?: O;
}
export interface O {
  /**
   * ${isList ? "@xmlAttribute" : ""}
   * @default ${text}
   */
  v: ${type};
}`,
      "parseR",
    );
    const result = reading(read, "<r><o/></r>");
    expect(result.value).toEqual(value === undefined ? {} : { o: { v: value } });
    expect(result.reports.map(({ reason }) => reason)).toEqual([
      value === undefined ? "invalid" : "defaultUsed",
    ]);
  });

  it("is not used for an integer that number would change", async () => {
    const read = await parserOf(
      `/** @xmlRoot r */
export interface R {
  o?: O;
}
export interface O {
  /**
   * @xmlInteger
   * @default 9007199254740993
   */
  v: number;
}`,
      "parseR",
    );
    expect(reading(read, "<r><o/></r>").value).toEqual({});
  });
});

/** The read option `onReport`: what a document has that the result does not. */

import { XmlDataError, type XmlReadOptions, type XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const MODEL = `
import type { XmlNode } from "@xmlez/adapter";

/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
  /** @xmlAttribute */
  id?: string;
  /** @xmlAttribute */
  size?: number;
  name?: string;
  visible?: boolean;
  look?: Look;
  nil?: number | null;
  /** @xmlList */
  tags?: string[];
  mode?: M | N;
  many?: number[];
  shapes?: (S | T)[];
  raw?: Raw;
  price?: Price;
  mixed?: Mixed;
  point?: Point;
}
/** @xmlNamespace urn:a a */
export interface Look {
  longitude?: number;
}
/** @xmlNamespace urn:a a */
export interface Raw {
  known?: string;
  /** @xmlAny */
  any?: XmlNode[];
  /** @xmlAnyAttribute */
  rest?: Record<string, string>;
}
/** @xmlNamespace urn:a a */
export interface Price {
  /** @xmlAttribute */
  currency?: string;
  /** @xmlText */
  value: number;
}
/** @xmlNamespace urn:a a */
export interface Mixed {
  content: (string | S)[];
}
/** @xmlNamespace urn:a a */
export class Point {
  x: number;
  constructor(init: { x: number }) {
    this.x = init.x;
  }
}
/** @xmlNamespace urn:a a */
export interface M {
  /** @xmlKind */
  kind: "m";
  /** @xmlText */
  value: string;
}
/** @xmlNamespace urn:b b */
export interface N {
  /** @xmlKind */
  kind: "n";
  /** @xmlText */
  value: string;
}
/** @xmlNamespace urn:a a */
export interface S {
  /** @xmlKind */
  kind: "s";
}
/** @xmlNamespace urn:a a */
export interface T {
  /** @xmlKind */
  kind: "t";
}
`;

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const OPTIONS: XmlReadOptions = { emptyScalars: "absent", preferElements: ["{urn:a}m"] };

let parse: (xml: string, options: XmlReadOptions) => unknown;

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
}, 60_000);

const documentOf = (content: string, attributes = ""): string =>
  `<r xmlns="urn:a" xmlns:b="urn:b" xmlns:xsi="${XSI}"${attributes}>${content}</r>`;

/** The reports for a document, which must read as it does without a callback. */
function reportsOf(xml: string, options: XmlReadOptions = OPTIONS): readonly XmlReadReport[] {
  const reports: XmlReadReport[] = [];
  const value = parse(xml, { ...options, onReport: (report) => reports.push(report) });
  expect(value).toEqual(parse(xml, options));
  return reports;
}

const short = (reports: readonly XmlReadReport[]): readonly string[] =>
  reports.map(({ reason, path, name }) => [reason, path, name ?? "-"].join(" "));

describe("onReport", () => {
  it.each<readonly [label: string, content: string, reports: readonly string[]]>([
    ["nothing, for a document that is read in full", "<name>a</name><s/><t/>", ["-"]],
    [
      "unknown elements",
      "<look><roll>0</roll><b:fovy>3</b:fovy><longitude>1</longitude></look>",
      ["unknownElement /r/look/roll {urn:a}roll", "unknownElement /r/look/fovy {urn:b}fovy"],
    ],
    [
      "a known element in the wrong place",
      "<look><name>a</name></look>",
      ["unknownElement /r/look/name {urn:a}name"],
    ],
    [
      "an index for unknown elements with the same name",
      "<c/><d/><c/>",
      [
        "unknownElement /r/c[0] {urn:a}c",
        "unknownElement /r/d {urn:a}d",
        "unknownElement /r/c[1] {urn:a}c",
      ],
    ],
    [
      "only the outermost unknown element",
      '<c d="1">text<e><f/></e></c>',
      ["unknownElement /r/c {urn:a}c"],
    ],
    [
      "an unknown element in another namespace or in none",
      '<c:c xmlns:c="urn:c"/><d xmlns=""/>',
      ["unknownElement /r/c {urn:c}c", "unknownElement /r/d d"],
    ],
    ["an element in a scalar", "<name>a<i>b</i></name>", ["unknownElement /r/name/i {urn:a}i"]],
    [
      "unknown attributes",
      '<name c="1">a</name><look b:d="2"/>',
      ["unknownAttribute /r/name/@c c", "unknownAttribute /r/look/@b:d {urn:b}d"],
    ],
    ["unknown text", "stray<name>a</name>", ["unknownText /r -"]],
    ["text in an object", "<look>stray</look>", ["unknownText /r/look -"]],
    ["an empty element", "<visible/>", ["emptyValue /r/visible {urn:a}visible"]],
    [
      "an empty element in a list of them",
      "<many>1</many><many> </many>",
      ["emptyValue /r/many[1] {urn:a}many"],
    ],
    [
      "an empty object, and its unknown attributes",
      '<price c="1"/>',
      ["emptyValue /r/price {urn:a}price", "unknownAttribute /r/price/@c c"],
    ],
    ["elements that are not preferred", "<b:n>1</b:n><m>2</m>", ["notPreferred /r/n {urn:b}n"]],
    [
      "an index for those with the same name",
      "<b:n>1</b:n><m>2</m><b:n>3</b:n>",
      ["notPreferred /r/n[0] {urn:b}n", "notPreferred /r/n[1] {urn:b}n"],
    ],
    [
      "everything in an element that is read as null",
      '<nil xsi:nil="true" c="1"><d/></nil>',
      ["unknownAttribute /r/nil/@c c", "unknownElement /r/nil/d {urn:a}d"],
    ],
    [
      "what is in the element around a list",
      '<tags c="1">text<item d="2">a</item><e/></tags>',
      [
        "unknownAttribute /r/tags/@c c",
        "unknownText /r/tags -",
        "unknownElement /r/tags/e {urn:a}e",
        "unknownAttribute /r/tags/item[0]/@d d",
      ],
    ],
    ["what is in the members of a union", '<s/><t c="1"/>', ["unknownAttribute /r/t[1]/@c c"]],
    [
      "an element in mixed content, but not its text",
      "<mixed>a<s/>b<c/></mixed>",
      ["unknownElement /r/mixed/c {urn:a}c"],
    ],
    [
      "what is in a class",
      "<point><x>1</x><y>2</y></point>",
      ["unknownElement /r/point/y {urn:a}y"],
    ],
    ["nothing that @xmlAny and @xmlAnyAttribute keep", '<raw c="1">a<d><e/></d></raw>', ["-"]],
    [
      "nothing for white space, comments, declarations and xsi: attributes",
      '\n<!-- c --><?p c?><look xmlns:c="urn:c" xsi:schemaLocation="a b">\n </look>',
      ["-"],
    ],
  ])("reports %s", (_label, content, expected) => {
    expect(short(reportsOf(documentOf(content)))).toEqual(
      expected.filter((report) => report !== "-"),
    );
  });

  it("reports an empty attribute", () => {
    expect(short(reportsOf(documentOf("", ' size=""')))).toEqual(["emptyValue /r/@size size"]);
  });

  it("gives a message and leaves out the name of text", () => {
    expect(reportsOf(documentOf("a<c/><visible/><b:n>1</b:n><m>2</m>", ' d="1"'))).toEqual(
      expect.arrayContaining([
        { reason: "unknownAttribute", path: "/r/@d", name: "d", message: "unknown attribute" },
        { reason: "unknownText", path: "/r", message: "unknown text" },
        { reason: "unknownElement", path: "/r/c", name: "{urn:a}c", message: "unknown element" },
        { reason: "emptyValue", path: "/r/visible", name: "{urn:a}visible", message: "no value" },
        {
          reason: "notPreferred",
          path: "/r/n",
          name: "{urn:b}n",
          message: "another element is preferred",
        },
      ]),
    );
  });

  it("applies the namespace aliases to the names", () => {
    const options = { namespaceAliases: { "urn:old": "urn:a" } };
    expect(short(reportsOf('<r xmlns="urn:old"><name>a</name><c/></r>', options))).toEqual([
      "unknownElement /r/c {urn:a}c",
    ]);
  });

  describe("with a prefix that is not declared", () => {
    it("reports an element by the name it is written with", () => {
      expect(reportsOf('<r xmlns="urn:a"><look><gx:c>1</gx:c></look></r>')).toEqual([
        {
          reason: "unknownElement",
          path: "/r/look/gx:c",
          name: "gx:c",
          message: 'unknown element: the prefix "gx" is not declared',
        },
      ]);
    });

    it("reports an attribute by the name it is written with", () => {
      expect(reportsOf('<r xmlns="urn:a" gx:c="1"/>')).toEqual([
        {
          reason: "unknownAttribute",
          path: "/r/@gx:c",
          name: "gx:c",
          message: 'unknown attribute: the prefix "gx" is not declared',
        },
      ]);
    });

    it("does not report xsi: attributes", () => {
      expect(reportsOf('<r xmlns="urn:a" xsi:schemaLocation="a b"/>')).toEqual([]);
    });

    it("reports attributes with xsi as the prefix of another namespace", () => {
      expect(short(reportsOf('<r xmlns="urn:a" xmlns:xsi="urn:c" xsi:d="1"/>'))).toEqual([
        "unknownAttribute /r/@xsi:d {urn:c}d",
      ]);
    });

    it("knows the prefix xml", () => {
      expect(short(reportsOf('<r xmlns="urn:a" xml:lang="en"/>'))).toEqual([
        "unknownAttribute /r/@xml:lang {http://www.w3.org/XML/1998/namespace}lang",
      ]);
    });
  });

  it("stops when the callback throws", () => {
    const error = new Error("enough");
    const onReport = (): never => {
      throw error;
    };
    expect(() => parse(documentOf("<c/>"), { onReport })).toThrow(error);
  });

  it("can report before the document is rejected", () => {
    const reports: XmlReadReport[] = [];
    const options: XmlReadOptions = { onReport: (report) => reports.push(report) };
    expect(() => parse(documentOf("<c/><look><longitude>x</longitude></look>"), options)).toThrow(
      XmlDataError,
    );
    expect(short(reports)).toEqual(["unknownElement /r/c {urn:a}c"]);
  });
});

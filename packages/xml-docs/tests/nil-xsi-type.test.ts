/** The `xsi:type` of an element with `xsi:nil`: reported when the object that is read does not have it. */

import { createDomParserAdapter } from "@xmlez/adapter-domparser";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { generateFromProgram } from "@xmlez/xml-docs";
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";

import { createTestProject } from "./helpers.js";

const NAMESPACE = "http://www.w3.org/2001/XMLSchema-instance";
const TYPE = `{${NAMESPACE}}type`;
const ADAPTERS = [fastXmlParserAdapter, createDomParserAdapter({ DOMParser })];

const VALUE = `
export interface V {
  /** @xmlAttribute */
  w?: string;
  /** @xmlText */
  value: string;
}
`;
const nilType = (...properties: string[]): string =>
  `export interface N {\n  /** @xmlNil */\n  nil: true;\n  ${properties.join("\n  ")}\n}\n`;
const rootOf = (property: string, types: string): string =>
  `/** @xmlRoot r */\nexport interface R {\n  ${property}\n}\n${VALUE}${types}`;
const REQUIRED = '/** @xmlType */\n  xsiType: "D";';
const OPTIONAL = '/** @xmlType */\n  xsiType?: "D";';
const REST = "/** @xmlAnyAttribute */\n  rest?: Record<string, string>;";

interface Result {
  readonly value: unknown;
  /** What is written inside of the root. */
  readonly xml: string;
  /** The paths of the reports. */
  readonly paths: readonly string[];
  readonly reports: readonly unknown[];
}

async function moduleOf(source: string) {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  return { code, module: await project.load("model.xml.ts") };
}

/** Reads elements in a root that declares the prefixes `xsi`, `i`, `a` and `b`; both adapters have to agree. */
async function readerOf(source: string): Promise<(content: string) => Result> {
  const { module } = await moduleOf(source);
  return (content) => {
    const xml = `<r xmlns:xsi="${NAMESPACE}" xmlns:i="${NAMESPACE}" xmlns:a="urn:a" xmlns:b="urn:b">${content}</r>`;
    const [first, second] = ADAPTERS.map((adapter): Result => {
      const reports: { readonly path: string }[] = [];
      const value = module.fn("parseR")(xml, adapter, {
        onReport: (report: { readonly path: string }) => reports.push(report),
      });
      // The callback changes nothing about the value.
      expect(module.fn("parseR")(xml, adapter)).toEqual(value);
      return {
        value,
        xml: String(module.fn("buildR")(value, adapter))
          .replace(/^<\?.*?\?>\s*/, "")
          .replace(/^<r[^>]*>\s*|\s*<\/r>\s*$/g, ""),
        paths: reports.map(({ path }) => path),
        reports,
      };
    });
    expect(second).toEqual(first);
    if (first === undefined) {
      throw new Error("no adapter");
    }
    return first;
  };
}

const KINDS = `
export interface KV {
  /** @xmlKind */
  kind: "e";
  /** @xmlText */
  value: string;
}
export interface KN {
  /** @xmlKind */
  kind: "e";
  /** @xmlNil */
  nil: true;
}
`;
const TYPED = `
export interface A {
  /** @xmlType */
  xsiType?: "A";
  /** @xmlText */
  value: string;
}
export interface B {
  /** @xmlType */
  xsiType: "B";
  /** @xmlText */
  value: string;
}
`;

describe("a nil element that loses its xsi:type", () => {
  it.each([
    ["null", rootOf("e: V | null;", ""), null],
    ["null in an array", rootOf("e: (V | null)[];", ""), [null]],
    ["null for a scalar", rootOf("e?: number | null;", ""), null],
    ["null beside types told apart by xsi:type", rootOf("e: A | B | null;", TYPED), null],
    ["a nil type", rootOf("e: V | N;", nilType()), { nil: true }],
    [
      "a nil type beside types of xsi:type",
      rootOf("e: A | B | N;", TYPED + nilType()),
      { nil: true },
    ],
  ])("gives one report: %s", async (_, source, value) => {
    const read = await readerOf(source);
    const { reports, ...result } = read('<e xsi:type="D" xsi:nil="true"/>');
    expect(result).toEqual({
      value: { e: value },
      xml: '<e xsi:nil="true"/>',
      paths: ["/r/e/@xsi:type"].map((path) =>
        Array.isArray(value) ? path.replace("/e", "/e[0]") : path,
      ),
    });
    expect(reports).toEqual([
      expect.objectContaining({
        reason: "unknownAttribute",
        name: TYPE,
        message: "unknown attribute",
      }),
    ]);
    // By its namespace, whatever the prefix is, and beside others.
    expect(read('<e i:type="D" x="1" i:nil="1"/>').paths.toSorted()).toEqual(
      [...result.paths, ...result.paths].map((path, index) =>
        path.replace("xsi:type", index === 0 ? "i:type" : "x"),
      ),
    );
    expect(read('<e xsi:nil="true"/>').paths).toEqual([]);
    // Not one of another namespace, or of none.
    expect(read('<e type="D" xsi:nil="true"/>').reports).toEqual([
      expect.objectContaining({ name: "type" }),
    ]);
  });

  it.each([
    ["with a member for the value", "e: KV | KN;"],
    ["with the nil member alone", "e: KN;"],
    ["in an array", "e: (KV | KN)[];"],
  ])("gives one report in a union of @xmlKind %s", async (_, property) => {
    const read = await readerOf(rootOf(property, KINDS));
    const { reports, xml } = read('<e xsi:type="D" xsi:nil="true"/>');
    expect(xml).toBe('<e xsi:nil="true"/>');
    expect(reports).toEqual([expect.objectContaining({ reason: "unknownAttribute", name: TYPE })]);
    expect(read('<e xsi:nil="true"/>').reports).toEqual([]);
  });

  it("gives none for an element that is not nil", async () => {
    for (const property of ["e: V | null;", "e: V | N;"]) {
      const read = await readerOf(rootOf(property, nilType()));
      for (const nil of ["", ' xsi:nil="false"']) {
        expect(read(`<e xsi:type="D"${nil}>1</e>`)).toMatchObject({
          value: { e: { value: "1" } },
          reports: [],
        });
      }
    }
  });
});

describe("a property of a nil type alone, which is read without xsi:nil too", () => {
  const SUBTYPE = `${KINDS}export interface KS extends KN {\n  /** @xmlAttribute */\n  w?: string;\n}\n`;
  const TYPED_NIL = KINDS.replace("nil: true;", 'nil: true;\n  /** @xmlType */\n  xsiType: "Q";');

  it.each([
    ["required", "e: KN;", KINDS],
    ["optional", "e?: KN;", KINDS],
    ["in an array", "e: KN[];", KINDS],
    ["in an @xmlList", "/** @xmlList */\n  list: KN[];", KINDS],
    ["or null", "e: KN | null;", KINDS],
    ["a subtype", "e: KS;", SUBTYPE],
    ["with an @xmlType", "e: KN;", TYPED_NIL],
  ])("gives a report only when the element is nil: %s", async (_, property, types) => {
    const read = await readerOf(rootOf(property, types));
    const inside = (element: string): string =>
      property.includes("@xmlList") ? `<list>${element.replace("<e", "<item")}</list>` : element;
    for (const nil of ["", ' xsi:nil="false"']) {
      expect(read(inside(`<e xsi:type="D"${nil}/>`)).reports).toEqual([]);
    }
    expect(read(inside('<e xsi:type="D" xsi:nil="true"/>')).reports).toEqual([
      expect.objectContaining({ reason: "unknownAttribute", name: TYPE }),
    ]);
  });

  it("looks for xsi:nil once in a nil type that only unions read", async () => {
    const { code } = await moduleOf(rootOf("e: KV | KN;", KINDS));
    expect(code.split("isNil(element, scope, options)")).toHaveLength(2);
  });
});

describe("a nil type that has the xsi:type", () => {
  const D = '<e xsi:type="D" xsi:nil="true"/>';
  const E = '<e xsi:type="E" xsi:nil="true"/>';

  it("gives no report for the type that @xmlType names, and one for another", async () => {
    for (const [property, written] of [
      [REQUIRED, D],
      [OPTIONAL, '<e xsi:nil="true"/>'],
    ] as const) {
      const read = await readerOf(rootOf("e: V | N;", nilType(property)));
      expect(read(D)).toMatchObject({ value: { e: { nil: true, xsiType: "D" } }, reports: [] });
      expect(words(read(D).xml)).toEqual(words(D));
      expect(read(E).paths).toEqual(["/r/e/@xsi:type"]);
      expect(words(read(E).xml)).toEqual(words(written));
      expect(read('<e i:type=" D " i:nil="true"/>').reports).toEqual([]);
      expect(read('<e xsi:nil="true"/>').reports).toEqual([]);
    }
  });

  it("compares the type that @xmlType names with its namespace", async () => {
    const named = '/** @xmlType urn:a a */\n  xsiType?: "D";';
    const read = await readerOf(rootOf("e: V | N;", nilType(named)));
    expect(read('<e xsi:type="a:D" xsi:nil="true"/>')).toMatchObject({
      value: { e: { xsiType: "D" } },
      reports: [],
    });
    expect(read('<e xmlns:o="urn:a" xsi:type="o:D" xsi:nil="true"/>').reports).toEqual([]);
    expect(read('<e xsi:type="b:D" xsi:nil="true"/>').paths).toEqual(["/r/e/@xsi:type"]);
    expect(read(D).paths).toEqual(["/r/e/@xsi:type"]);
  });

  it("gives no report with @xmlAnyAttribute, which keeps it", async () => {
    for (const [properties, written] of [
      [[REST], E],
      [[OPTIONAL, REST], E],
      [[REQUIRED, REST], D],
    ] as const) {
      const read = await readerOf(rootOf("e: V | N;", nilType(...properties)));
      const { value, xml, reports } = read(E);
      expect(value).toMatchObject({ e: { nil: true, rest: { "xsi:type": "E" } } });
      expect(words(xml)).toEqual(words(written));
      expect(reports).toEqual([]);
    }
  });

  it("gives no report when it is an ordinary attribute", async () => {
    const attribute = `/** @xmlAttribute type\n   * @xmlNamespace ${NAMESPACE} xsi */\n  type?: string;`;
    const read = await readerOf(rootOf("e: V | N;", nilType(attribute)));
    for (const xml of [E, E.replaceAll("xsi:", "i:")]) {
      expect(read(xml)).toMatchObject({ value: { e: { nil: true, type: "E" } }, reports: [] });
      expect(words(read(xml).xml)).toEqual(words(E));
    }
  });
});

const words = (xml: string): string[] => xml.split(/[\s<>/]+/).toSorted();

it("is reported for a nil type that is a root, when the root is nil", async () => {
  const source = rootOf("e: V | N;", nilType()).replace(
    "export interface N",
    "/** @xmlRoot n */\nexport interface N",
  );
  const { module } = await moduleOf(source);
  const pathsOf = (nil: string): string[] => {
    const paths: string[] = [];
    module.fn("parseN")(`<n xmlns:xsi="${NAMESPACE}" xsi:type="D"${nil}/>`, fastXmlParserAdapter, {
      onReport: ({ path }: { readonly path: string }) => paths.push(path),
    });
    return paths;
  };
  expect(pathsOf(' xsi:nil="true"')).toEqual(["/n/@xsi:type"]);
  expect(pathsOf(' xsi:nil="false"')).toEqual([]);
  expect(pathsOf("")).toEqual([]);
});

it("adds no code to a parser without nil elements", async () => {
  const { code } = await moduleOf(rootOf("e: V;", ""));
  expect(code).not.toContain("reportXsiType");
});

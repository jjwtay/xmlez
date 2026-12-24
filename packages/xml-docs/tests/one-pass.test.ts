/** Generated readers go through the children of an element once, and write each full name once. */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  createElement,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
  type XmlAdapter,
  type XmlNode,
  type XmlReadReport,
} from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { rolldown } from "rolldown";
import { describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const IMPORT = 'import type { XmlNode } from "@xmlez/adapter";\n';

async function generated(source: string) {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  return { project, code, module: await project.load("model.xml.ts") };
}

/** Reads a document, and gives the value, its reports and what is written back. */
async function readerOf(source: string) {
  const { module } = await generated(source);
  return (xml: string, options: object = {}, from: XmlAdapter = adapter) => {
    const reports: Pick<XmlReadReport, "reason" | "path">[] = [];
    const value = module.fn("parseR")(xml, from, {
      onReport: ({ reason, path: at }: XmlReadReport) => reports.push({ reason, path: at }),
      ...options,
    });
    return { value, reports, xml: String(module.fn("buildR")(value, adapter)) };
  };
}

const letters = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) => `p${index}`);

const typeWith = (count: number): string => `/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
${letters(count)
  .map((name) => `  ${name}?: string;`)
  .join("\n")}
}
`;

/** How often the tag of the child `p0` is looked up while a document is read. */
async function lookups(count: number, options: object): Promise<number> {
  const { module } = await generated(typeWith(count));
  let found = 0;
  const counted = (node: XmlNode): XmlNode =>
    isXmlText(node) || getTagName(node) !== "p0"
      ? node
      : new Proxy(node, {
          ownKeys: (target) => {
            found++;
            return Reflect.ownKeys(target);
          },
        });
  const counting: XmlAdapter = {
    ...adapter,
    parse: (xml) => {
      const [root] = adapter.parse(xml);
      return [createElement(getTagName(root), getAttributes(root), getChildren(root).map(counted))];
    },
  };
  expect(module.fn("parseR")('<r xmlns="urn:a"><p0>x</p0></r>', counting, options)).toEqual({
    p0: "x",
  });
  return found;
}

describe("the children of an element", () => {
  it.each([
    ["no options", {}],
    ["onReport", { onReport: () => {} }],
    ["errors: report", { onReport: () => {}, errors: "report" }],
  ])("are gone through once, however many properties there are: %s", async (_, options) => {
    expect(await lookups(20, options)).toBe(await lookups(2, options));
  });

  it("are read in the order of the properties", async () => {
    const read = await readerOf(typeWith(5));
    const { value } = read('<r xmlns="urn:a"><p3>3</p3><p0>0</p0><p4>4</p4><p1>1</p1></r>');
    expect(Object.keys(Object(value))).toEqual(["p0", "p1", "p3", "p4"]);
  });

  it("are found by their namespace, with any prefix and where it is declared again", async () => {
    const read = await readerOf(`/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
  name?: string;
  many?: string[];
  inner?: R2;
}
/** @xmlNamespace urn:b b */
export interface R2 {
  name?: string;
}
`);
    expect(
      read(
        `<x:r xmlns:x="urn:a" xmlns:y="urn:a"><y:many>1</y:many><x:name>n</x:name><x:many>2</x:many><z:many xmlns:z="urn:a">3</z:many><x:many xmlns:x="urn:c">4</x:many><y:inner xmlns:y="urn:a" xmlns:x="urn:b"><x:name>b</x:name><y:name>a</y:name></y:inner></x:r>`,
      ),
    ).toMatchObject({
      value: { name: "n", many: ["1", "2", "3"], inner: { name: "b" } },
      reports: [
        { reason: "unknownElement", path: "/r/many" },
        { reason: "unknownElement", path: "/r/inner/name" },
      ],
    });
  });

  it("are found by namespaceAliases, which belong to one read", async () => {
    const read = await readerOf(typeWith(2));
    const xml = '<r xmlns="urn:a"><p0>1</p0><p1 xmlns="urn:old">2</p1></r>';
    const aliases = { namespaceAliases: { "urn:old": "urn:a" } };
    expect(read(xml).value).toEqual({ p0: "1" });
    expect(read(xml, aliases)).toMatchObject({ value: { p0: "1", p1: "2" }, reports: [] });
    expect(read(xml).value).toEqual({ p0: "1" });
  });

  it("are looked at again when the same tree is read after a change", async () => {
    const read = await readerOf(typeWith(2));
    const child = createElement("p0", {}, [{ "#text": "1" }]);
    const children: XmlNode[] = [child];
    const root = createElement("r", { xmlns: "urn:a" }, children);
    const same: XmlAdapter = { ...adapter, parse: () => [root] };
    expect(read("", {}, same).value).toEqual({ p0: "1" });
    children.push(createElement("p1", {}, [{ "#text": "2" }]));
    expect(read("", {}, same).value).toEqual({ p0: "1", p1: "2" });
  });

  it("are matched as they are written where a type has no namespace", async () => {
    const read = await readerOf(`/** @xmlRoot r */
export interface R {
  item?: string;
  choice?: (A | B)[];
}
/** @xmlNamespace urn:b b */
export interface A {
  /** @xmlKind k */
  kind: "a";
  /** @xmlText */
  value: string;
}
export interface B {
  /** @xmlKind k */
  kind: "b";
  /** @xmlText */
  value: string;
}
`);
    // Both members match the last element: the first one in the union wins.
    expect(
      read(
        '<r><item xmlns="urn:x">1</item><x:item xmlns:x="urn:x"/><k>2</k><k xmlns="urn:b">3</k></r>',
      ),
    ).toMatchObject({
      value: {
        item: "1",
        choice: [
          { kind: "b", value: "2" },
          { kind: "a", value: "3" },
        ],
      },
      reports: [{ reason: "unknownElement", path: "/r/item" }],
    });
  });

  it("are kept by a wildcard before, between and after the others", async () => {
    const read = await readerOf(`${IMPORT}/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
  p?: string;
  q?: string;
  /** @xmlAny */
  rest?: XmlNode[];
}
`);
    const { value, reports, xml } = read(
      '<r xmlns="urn:a" xmlns:f="urn:f"> <f:x/><p>1</p>t<f:y f:k="1"><p/></f:y> <q>2</q><z/></r>',
    );
    expect(value).toMatchObject({ p: "1", q: "2" });
    const rest: unknown = Reflect.get(Object(value), "rest");
    expect(JSON.stringify(rest)).toMatch(/f:x.*"t".*f:y.*z/);
    expect(rest).toHaveLength(4);
    expect(reports).toEqual([]);
    expect(xml).toContain("urn:f");
  });

  it("are read in mixed content and in lists, with the text in its place", async () => {
    const read = await readerOf(`/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
  mixed?: Mixed;
  /** @xmlList */
  tags?: string[];
}
/** @xmlNamespace urn:a a */
export interface Mixed {
  content: (string | B)[];
}
/** @xmlNamespace urn:a a */
export interface B {
  /** @xmlKind */
  kind: "b";
  /** @xmlText */
  value: string;
}
`);
    expect(
      read(
        '<r xmlns="urn:a"><mixed>x<c/><b>1</b>y<b>2</b></mixed><tags><item>1</item><c/><item>2</item></tags></r>',
      ),
    ).toMatchObject({
      value: {
        mixed: { content: ["x", { kind: "b", value: "1" }, "y", { kind: "b", value: "2" }] },
        tags: ["1", "2"],
      },
      reports: [
        { reason: "unknownElement", path: "/r/mixed/c" },
        { reason: "unknownElement", path: "/r/tags/c" },
      ],
    });
  });
});

describe("absent members", () => {
  it("are left out, and those that are there keep their order", async () => {
    const read = await readerOf(`${IMPORT}/** @xmlRoot r */
export interface R {
  /** @xmlAttribute */
  id?: string;
  b?: boolean;
  many?: number[];
  nil?: string | null;
  /** @xmlAny */
  rest?: XmlNode[];
  /** @xmlAnyAttribute */
  others?: Record<string, string>;
}
`);
    expect(Object.entries(Object(read("<r/>").value))).toEqual([]);
    const xml =
      '<r x="1" id="" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><nil xsi:nil="true"/><many>0</many><b>false</b></r>';
    expect(Object.entries(Object(read(xml).value)).slice(0, 4)).toEqual([
      ["id", ""],
      ["b", false],
      ["many", [0]],
      ["nil", null],
    ]);
  });

  it("are not taken from what every object inherits", async () => {
    const read = await readerOf(typeWith(2));
    const inherited: object = Object.getPrototypeOf({});
    Object.defineProperty(inherited, "extra", {
      value: "inherited",
      writable: true,
      enumerable: true,
      configurable: true,
    });
    try {
      const { value } = read('<r xmlns="urn:a"><p0>1</p0></r>');
      expect(Object.getOwnPropertyNames(value)).toEqual(["p0"]);
    } finally {
      Reflect.deleteProperty(inherited, "extra");
    }
  });

  it("are left out beside a member named __proto__", async () => {
    const read = await readerOf(`/** @xmlRoot r */
export interface R {
  a?: string;
  /** @xmlElement p */
  ["__proto__"]?: string;
}
`);
    const { value } = read("<r><p>1</p></r>");
    expect(Object.entries(Object(value))).toEqual([["__proto__", "1"]]);
  });
});

describe("a generated module", () => {
  const TWO_ROOTS = `${typeWith(3)}
/**
 * @xmlRoot other
 * @xmlNamespace urn:other o
 */
export interface Other {
  only?: (C | D)[];
}
/** @xmlNamespace urn:other o */
export interface C {
  /** @xmlKind */
  kind: "c";
}
/** @xmlNamespace urn:other o */
export interface D {
  /** @xmlKind */
  kind: "d";
}
`;

  it("writes each full name once", async () => {
    const { code } = await generated(TWO_ROOTS);
    const names = code.match(/\{urn:[a-z]+\}\w+/g) ?? [];
    expect(names.toSorted()).toEqual(
      ["r", "p0", "p1", "p2"]
        .map((name) => `{urn:a}${name}`)
        .concat(["other", "c", "d"].map((name) => `{urn:other}${name}`))
        .toSorted(),
    );
  });

  it("leaves out absent members in one place", async () => {
    const { code } = await generated(typeWith(20));
    expect(code.match(/\.\.\.\(v\d+/g) ?? []).toEqual([]);
    expect(code.match(/defined\(\{/g)).toHaveLength(1);
  });

  it("can be bundled without the types of the roots that are not used", async () => {
    const { project } = await generated(TWO_ROOTS);
    const entry = project.file("entry.ts");
    await mkdir(path.dirname(entry), { recursive: true });
    await writeFile(entry, 'export { parseR } from "./model.xml.js";\n');
    const bundle = await rolldown({
      input: entry,
      external: ["@xmlez/adapter"],
      resolve: { extensionAlias: { ".js": [".ts", ".js"] } },
    });
    const { output } = await bundle.generate({ format: "esm" });
    await bundle.close();
    expect(output[0].code).toContain("urn:a}p2");
    expect(output[0].code).not.toContain("urn:other}");
  });
});

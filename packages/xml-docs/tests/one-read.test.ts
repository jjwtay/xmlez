/** What a generated parser keeps for the time of one read: its options, reports and full names. */

import {
  XmlDataError,
  createElement,
  type XmlAdapter,
  type XmlElement,
  type XmlReadOptions,
  type XmlReadReport,
} from "@xmlez/adapter";
import { saxAdapter as adapter } from "@xmlez/adapter-sax";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const MODEL = `
/**
 * @xmlRoot r
 * @xmlNamespace urn:x x
 */
export interface R {
  /** @xmlAttribute */
  id?: string;
  /** @xmlElement id */
  idElement?: number;
  /**
   * @xmlAttribute
   * @xmlNamespace urn:y y
   */
  mark?: string;
  /** @xmlElement item */
  items: Item[];
  strict?: Strict;
  group?: Group;
}
/** @xmlNamespace urn:x x */
export interface Item {
  /** @xmlAttribute */
  a?: number;
  n?: number;
  /** @xmlElement item */
  items: Item[];
  /** @xmlAnyAttribute */
  rest?: Readonly<Record<string, string>>;
}
/** @xmlNamespace urn:x x */
export interface Strict {
  must: number;
  n?: number;
  inner?: Strict;
}
/** @xmlNamespace urn:x x */
export interface Group {
  /** @xmlOpenGroup */
  member: One | Two;
}
/** @xmlNamespace urn:x x */
export interface One {
  /** @xmlKind */
  kind: "one";
}
/** @xmlNamespace urn:x x */
export interface Two {
  /** @xmlKind */
  kind: "two";
}
`;

/** Types without namespaces, for which the builder does not mark names. */
const PLAIN = `
/** @xmlRoot r */
export interface R {
  /** @xmlAnyAttribute */
  readonly rest?: Readonly<Record<string, string>>;
}
`;

interface Model {
  parse(xml: string, options?: XmlReadOptions, from?: XmlAdapter): unknown;
  build(value: unknown): string;
}

async function modelOf(source: string): Promise<Model> {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return {
    parse: (xml, options, from = adapter) => module.fn("parseR")(xml, from, options),
    build: (value) => String(module.fn("buildR")(value, adapter)),
  };
}

let model: Model;

beforeAll(async () => {
  model = await modelOf(MODEL);
}, 60_000);

const root = (content: string, attributes = ""): string =>
  `<r xmlns="urn:x"${attributes}>${content}</r>`;

/** The value and the reports of a document read with these options. */
function read(xml: string, options: XmlReadOptions = {}) {
  const reports: string[] = [];
  const onReport = ({ reason, path }: XmlReadReport): number => reports.push(`${reason} ${path}`);
  return { value: model.parse(xml, { onReport, ...options }), reports };
}

const BAD = root(
  '<id/><item a="x"><n>q</n><item u="1"><zz/></item></item><strict><zz/><n>1</n></strict>',
  ' b="1"',
);

describe("reports", () => {
  it.each(["throw", "report"] as const)(
    'stop the read at the first when onReport throws, with "%s"',
    (errors) => {
      let calls = 0;
      const onReport = (): never => {
        calls++;
        throw new Error("enough");
      };
      expect(() =>
        model.parse(root("<strict><must>1</must><zz/></strict><zz/>"), { errors, onReport }),
      ).toThrow("enough");
      expect(calls).toBe(1);
    },
  );

  it("from inside an element that is left out do not appear, also in one that is kept", () => {
    const inner = "<inner><zz/><must>x</must></inner>";
    const { value, reports } = read(root(`<strict><must>1</must>${inner}</strict>`), {
      errors: "report",
    });
    expect(value).toEqual({ items: [], strict: { must: 1 } });
    expect(reports).toEqual(["invalid /r/strict/inner"]);
    expect(read(root(`<strict>${inner}</strict>`), { errors: "report" }).reports).toEqual([
      "invalid /r/strict",
    ]);
  });

  it("come as soon as the outermost value that can be left out is read", () => {
    const seen: string[] = [];
    // The children of an item are only looked at when it is read.
    const item = (name: string): XmlElement => ({
      get item() {
        seen.push(`read ${name}`);
        return [createElement("y")];
      },
    });
    const tree = createElement("r", { xmlns: "urn:x" }, [item("first"), item("second")]);
    model.parse(
      "",
      { errors: "report", onReport: ({ path }) => seen.push(path) },
      {
        ...adapter,
        parse: () => [tree],
      },
    );
    const once = seen.filter((entry, index) => seen.indexOf(entry) === index);
    expect(once).toEqual(["read first", "/r/item[0]/y", "read second", "/r/item[1]/y"]);
  });

  it("that are held end the read when onReport throws an XmlDataError", () => {
    let calls = 0;
    const onReport = (): void => {
      if (++calls === 2) throw new XmlDataError("/mine", "mine");
    };
    expect(() => model.parse(BAD, { errors: "report", onReport })).toThrow("/mine: mine");
    expect(calls).toBe(2);
  });
});

describe('errors: "ignore"', () => {
  it.each<XmlReadOptions>([
    {},
    { emptyScalars: "absent" },
    { unknownMembers: "leaveOut" },
    { emptyScalars: "absent", unknownMembers: "leaveOut" },
  ])('reads the same as "report", with %o', (options) => {
    const group = '<group><f:other xmlns:f="urn:f"/></group>';
    for (const xml of [BAD, BAD.replace("<id/>", `<id/>${group}`), root("<item/>")]) {
      const reported = read(xml, { ...options, errors: "report" });
      const ignored = read(xml, { ...options, errors: "ignore" });
      expect(ignored.value).toEqual(reported.value);
      expect(ignored.reports).toEqual([]);
      expect(model.parse(xml, { ...options, errors: "ignore" })).toEqual(reported.value);
    }
  });

  it("still rejects a document that cannot be read", () => {
    expect(() => model.parse("<other/>", { errors: "ignore" })).toThrow(XmlDataError);
    expect(() => model.parse("<r", { errors: "ignore" })).toThrow();
  });
});

it("options that are inherited from another object count, also inside of elements", () => {
  const reports: string[] = [];
  const options: XmlReadOptions = Object.create({
    errors: "report",
    emptyScalars: "absent",
    booleans: "exact",
    onReport: ({ reason, path }: XmlReadReport) => reports.push(`${reason} ${path}`),
  });
  const xml = root("<item><item><n/></item><n>x</n></item>");
  expect(model.parse(xml, options)).toEqual({ items: [{ items: [{ items: [] }] }] });
  expect(reports).toEqual(["invalid /r/item[0]/n", "emptyValue /r/item[0]/item[0]/n"]);
});

describe("full names", () => {
  it("are right for one prefix with two namespaces", () => {
    const xml =
      '<p:r xmlns:p="urn:x" p:mark="no"><p:item><p:n>1</p:n></p:item>' +
      '<p:item xmlns:p="urn:z"><p:n>2</p:n></p:item>' +
      '<q:item xmlns:q="urn:x" xmlns:p="urn:z"><q:n>3</q:n><p:n>4</p:n></q:item>' +
      "<p:item><p:n>5</p:n></p:item></p:r>";
    expect(read(xml)).toEqual({
      value: {
        items: [
          { items: [], n: 1 },
          { items: [], n: 3, rest: { "xmlns:q": "urn:x", "xmlns:p": "urn:z" } },
          { items: [], n: 5 },
        ],
      },
      reports: [
        "unknownAttribute /r/@p:mark",
        "unknownElement /r/item",
        "unknownElement /r/item[1]/n",
      ],
    });
    expect(read('<r xmlns="urn:x" xmlns:p="urn:y" p:mark="yes"/>').value).toEqual({
      items: [],
      mark: "yes",
    });
  });

  it("belong to one read, also with other namespaceAliases", () => {
    const xml = '<r xmlns="urn:old"><item><n>1</n></item></r>';
    const value = { items: [{ items: [], n: 1 }] };
    const aliased = { namespaceAliases: { "urn:old": "urn:x" } };
    expect(read(xml, aliased).value).toEqual(value);
    expect(() => read(xml)).toThrow("expected root");
    expect(() => read(xml, { namespaceAliases: { "urn:old": "urn:z" } })).toThrow("expected root");
    expect(read(xml, aliased).value).toEqual(value);
  });

  it("tell an element from an attribute with the same name and no prefix", () => {
    const good = root("<id>5</id>", ' id="k"');
    expect(read(good)).toEqual({ value: { id: "k", idElement: 5, items: [] }, reports: [] });
    expect(
      read(root("<zz/><strict zz='1'><must>1</must><zz/></strict>", ' zz="1"')).reports,
    ).toEqual([
      "unknownAttribute /r/@zz",
      "unknownElement /r/zz",
      "unknownAttribute /r/strict/@zz",
      "unknownElement /r/strict/zz",
    ]);
  });
});

const entries = (value: unknown): unknown => Object.entries(Object(value));

describe("an attribute named __proto__", () => {
  it("is kept with @xmlAnyAttribute and written back, and reported without it", () => {
    const xml = root(
      '<item __proto__="x" other="y"/><strict __proto__="z"><must>1</must></strict>',
    );
    const reports: (string | undefined)[] = [];
    const value = model.parse(xml, { onReport: ({ name }) => reports.push(name) });
    const [item] = Object(value).items;
    expect(entries(item.rest)).toEqual([
      ["__proto__", "x"],
      ["other", "y"],
    ]);
    expect(reports).toEqual(["__proto__"]);
    expect(model.build(value)).toContain('item __proto__="x" other="y"/>');
  });

  it("is written back by types without namespaces", async () => {
    const plain = await modelOf(PLAIN);
    const value = plain.parse('<r __proto__="x" other="y"/>');
    expect(entries(Object(value).rest)).toEqual([
      ["__proto__", "x"],
      ["other", "y"],
    ]);
    expect(plain.build(value)).toBe('<r __proto__="x" other="y"/>');
  });

  it.each(["", " * @xmlNamespace urn:x x\n"])(
    "is read and written as a property",
    async (namespace) => {
      const { parse, build } = await modelOf(
        `/**\n * @xmlRoot r\n${namespace} */\nexport interface R {\n  /** @xmlAttribute __proto__ */\n  mark?: string;\n}`,
      );
      const xml = `<r${namespace === "" ? "" : ' xmlns="urn:x"'} __proto__="x"/>`;
      expect(parse(xml)).toEqual({ mark: "x" });
      expect(build({ mark: "x" })).toContain('__proto__="x"');
    },
  );

  it("is kept on an element that is kept as it is, with its namespace declared on the root", async () => {
    const { parse, build } = await modelOf(
      'import type { XmlNode } from "@xmlez/adapter";\n' +
        "/**\n * @xmlRoot r\n * @xmlNamespace urn:x x\n */\nexport interface R {\n  /** @xmlAny */\n  rest: XmlNode[];\n}",
    );
    const xml = '<r xmlns="urn:x" xmlns:a="urn:a"><a:b __proto__="x" y="z"/></r>';
    const written = build(parse(xml));
    expect(written).toMatch(/<a:b [^>]*__proto__="x"/);
    expect(build(parse(written))).toBe(written);
  });
});

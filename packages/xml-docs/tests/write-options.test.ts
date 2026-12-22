/** The `prefixes` option of generated build functions. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject, type LoadedModule, type TestProject } from "./helpers.js";
import { meaning } from "./meaning.js";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";

/** Nothing here keeps attributes or raw content. `Two` and `Book` use different prefixes for urn:a. */
const BOOKS = `
/**
 * @xmlRoot book
 * @xmlNamespace urn:a a
 */
export interface Book {
  title: string;
  /**
   * @xmlAttribute
   * @xmlNamespace urn:a a
   */
  code?: string;
  /** @xmlNamespace urn:b b */
  rating?: number | null;
  /** @xmlNamespace */
  box?: Box;
  two?: Two;
}

export interface Box {
  /** @xmlNamespace urn:a a */
  title?: string;
  plain?: string;
}

/**
 * @xmlRoot two
 * @xmlNamespace urn:a a2
 */
export interface Two {
  title?: string;
  /**
   * @xmlAttribute
   * @xmlNamespace urn:a a2
   */
  code?: string;
}

/** @xmlRoot bare */
export interface Bare {
  /** @xmlNamespace urn:a a */
  title?: string;
  plain?: string;
}
`;

/** Raw content, kept attributes and types chosen by xsi:type. */
const FEEDS = `
import type { XmlNode } from "@xmlez/adapter";

/**
 * @xmlRoot feed
 * @xmlNamespace urn:a a
 */
export interface Feed {
  /**
   * @xmlAttribute
   * @xmlNamespace urn:a a
   */
  own?: string;
  title?: string;
  /** @xmlNamespace urn:b b */
  rating?: string;
  shape?: (Circle | Plain)[];
  /** @xmlNamespace */
  bare?: (Circle | Plain)[];
  feed?: Feed[];
  loose?: Loose;
  /** @xmlAny */
  raw?: XmlNode[];
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}

/** @xmlNamespace urn:a a */
export interface Loose {
  feed?: Feed;
}

/** @xmlNamespace urn:a a */
export interface Circle {
  /** @xmlType */
  xsiType: "Circle";
  r?: number;
}

export interface Plain {
  /** @xmlType */
  xsiType: "Plain";
  size?: number;
}
`;

const NONE = `
/** @xmlRoot note */
export interface Note {
  text: string;
}
`;

const modules = new Map<string, LoadedModule>();
let project: TestProject;

beforeAll(async () => {
  project = await createTestProject({ "books.ts": BOOKS, "feeds.ts": FEEDS, "none.ts": NONE });
  for (const name of ["books", "feeds", "none"]) {
    const result = project.withProgram([`${name}.ts`], (program) =>
      generateFromProgram(program, { outFile: project.file(`${name}.xml.ts`) }),
    );
    expect(result.diagnostics).toEqual([]);
    await project.write(`${name}.xml.ts`, result.code);
    modules.set(name, await project.load(`${name}.xml.ts`));
  }
}, 60_000);

type Prefixes = Readonly<Record<string, string>>;

const call = (file: string, name: string, ...args: readonly unknown[]): unknown =>
  modules.get(file)?.fn(name)(...args);
const parse = (file: string, root: string, xml: string): unknown =>
  call(file, `parse${root}`, xml, adapter);
const build = (file: string, root: string, value: unknown, prefixes?: Prefixes): string =>
  String(
    call(file, `build${root}`, value, adapter, ...(prefixes === undefined ? [] : [{ prefixes }])),
  );

/** Builds with the option, and checks that the document means the same as without it. */
function written(file: string, root: string, value: unknown, prefixes: Prefixes): string {
  const xml = build(file, root, value, prefixes);
  expect(meaning(xml)).toEqual(meaning(build(file, root, value)));
  // Building what was parsed again changes nothing, however often.
  const again = build(file, root, parse(file, root, xml), prefixes);
  expect(again).toBe(xml);
  expect(build(file, root, parse(file, root, again), prefixes)).toBe(xml);
  return xml;
}

const book = (prefixes: Prefixes, value: object = { title: "t" }): string =>
  written("books", "Book", value, prefixes);
const feed = (prefixes: Prefixes, value: object): string =>
  written("feeds", "Feed", value, prefixes);

const reading = (xml: string): object => Object(parse("feeds", "Feed", xml));

const DEFAULT: Prefixes = { "urn:a": "" };

/** The declarations of the feeds module with `""` for urn:a. */
const ROOT = `xmlns="urn:a" xmlns:a="urn:a" xmlns:xsi="${XSI}" xmlns:b="urn:b"`;

describe("the prefixes option", () => {
  it("generates code that type-checks under strict compiler options", () => {
    expect(project.typeErrors(["books.xml.ts", "feeds.xml.ts", "none.xml.ts"])).toEqual([]);
  });

  it("is on every build function, and changes nothing when it is empty", () => {
    const value = { title: "t", code: "c", rating: 1, box: { title: "u", plain: "p" } };
    const plain = build("books", "Book", value);
    expect(plain).toBe(
      `<a:book xmlns:a="urn:a" xmlns:a2="urn:a" xmlns:b="urn:b" xmlns:xsi="${XSI}" a:code="c"><a:title>t</a:title><b:rating>1</b:rating><box><a:title>u</a:title><plain>p</plain></box></a:book>`,
    );
    expect(call("books", "buildBook", value, adapter, {})).toBe(plain);
    expect(build("books", "Book", value, {})).toBe(plain);
    expect(build("none", "Note", { text: "x" }, DEFAULT)).toBe("<note><text>x</text></note>");
  });

  it("writes a namespace as the default one with an empty prefix", () => {
    expect(book(DEFAULT, { title: "t", rating: 1 })).toBe(
      `<book xmlns="urn:a" xmlns:a="urn:a" xmlns:a2="urn:a" xmlns:b="urn:b" xmlns:xsi="${XSI}"><title>t</title><b:rating>1</b:rating></book>`,
    );
  });

  it("writes another prefix, and keeps the declarations of the tags' prefixes", () => {
    expect(book({ "urn:a": "bk" }, { title: "t", code: "c" })).toBe(
      `<bk:book xmlns:bk="urn:a" xmlns:a="urn:a" xmlns:a2="urn:a" xmlns:b="urn:b" xmlns:xsi="${XSI}" bk:code="c"><bk:title>t</bk:title></bk:book>`,
    );
  });

  it("uses one prefix for a namespace that has two in the types", () => {
    const value = { title: "t", code: "c", two: { title: "u", code: "d" } };
    expect(book({ "urn:a": "a" }, value)).toContain(
      `<a:title>t</a:title><a:two a:code="d"><a:title>u</a:title></a:two>`,
    );
    // An attribute keeps the prefix of its own tag, as the default namespace does not cover it.
    expect(book(DEFAULT, value)).toContain(
      `a:code="c"><title>t</title><two a2:code="d"><title>u</title></two>`,
    );
  });

  it("puts elements in no namespace out of the default one, and back in below them", () => {
    expect(book(DEFAULT, { title: "t", box: { title: "u", plain: "p" } })).toContain(
      `<title>t</title><box xmlns=""><title xmlns="urn:a">u</title><plain>p</plain></box></book>`,
    );
    expect(written("books", "Bare", { title: "t", plain: "p" }, DEFAULT)).toBe(
      `<bare xmlns:a="urn:a" xmlns:a2="urn:a" xmlns:b="urn:b" xmlns:xsi="${XSI}"><title xmlns="urn:a">t</title><plain>p</plain></bare>`,
    );
  });

  it("covers xsi:nil elements", () => {
    expect(book({ "urn:b": "" }, { title: "t", rating: null })).toContain(`<rating xsi:nil="true"`);
  });
});

describe("the prefixes option, with xsi:type", () => {
  it("writes the type's name with the chosen prefix", () => {
    const value = { shape: [{ xsiType: "Circle", r: 1 }] };
    expect(feed(DEFAULT, value)).toBe(
      `<feed ${ROOT}><shape xsi:type="Circle"><r>1</r></shape></feed>`,
    );
    expect(feed({ "urn:a": "z" }, value)).toContain(
      `<z:shape xsi:type="z:Circle"><z:r>1</z:r></z:shape>`,
    );
  });

  it("keeps the prefix of an element whose type is in no namespace", () => {
    expect(feed(DEFAULT, { shape: [{ xsiType: "Plain", size: 1 }] })).toContain(
      `<a:shape xsi:type="Plain" xmlns=""><size>1</size></a:shape>`,
    );
  });

  it("uses the kept prefix for a type where the default namespace is another", () => {
    const value = { bare: [{ xsiType: "Circle", r: 1 }, { xsiType: "Plain" }] };
    expect(feed(DEFAULT, value)).toContain(
      `<bare xsi:type="a:Circle" xmlns=""><r xmlns="urn:a">1</r></bare><bare xsi:type="Plain" xmlns=""/>`,
    );
  });
});

describe("the prefixes option, with raw content", () => {
  it("keeps raw content in no namespace", () => {
    const value = parse("feeds", "Feed", `<b:feed xmlns:b="urn:a"><plain><c/></plain></b:feed>`);
    expect(feed(DEFAULT, Object(value))).toContain(`<plain xmlns=""><c/></plain>`);
  });

  it("leaves raw content alone that has its own declarations", () => {
    const xml = `<b:feed xmlns:b="urn:a"><x xmlns="urn:x"/><o:y xmlns:o="urn:o" k="1"/></b:feed>`;
    const value = parse("feeds", "Feed", xml);
    expect(feed(DEFAULT, Object(value))).toContain(
      `<x xmlns="urn:x"/><o:y xmlns:o="urn:o" k="1"/>`,
    );
  });
});

describe("the prefixes option, with kept attributes", () => {
  it("drops a kept default declaration that says something else", () => {
    const value = { other: { xmlns: "urn:o", k: "1" }, feed: [{ other: { xmlns: "urn:o" } }] };
    expect(feed(DEFAULT, value)).toBe(`<feed ${ROOT} k="1"><feed/></feed>`);
  });

  it("does not let a kept declaration take the chosen prefix", () => {
    // Nothing uses the first one; o:k needs the second.
    expect(feed({ "urn:a": "o" }, { title: "t", other: { "xmlns:o": "urn:o" } })).toContain(
      `<o:title>t</o:title>`,
    );
    const xml = `<a:feed xmlns:a="urn:a"><a:feed xmlns:o="urn:o" o:k="1"><a:title>t</a:title></a:feed></a:feed>`;
    const result = feed({ "urn:a": "o" }, reading(xml));
    expect(result).toContain(`o:k="1"`);
    expect(result).toContain(`<a:title>t</a:title>`);
  });

  it("declares the prefix of a kept attribute that the option gives to another namespace", () => {
    // Reading leaves out xmlns:b, since the builder declares it.
    const value = reading(
      `<a:feed xmlns:a="urn:a"><a:loose xmlns:b="urn:b"><a:feed b:k="1"/></a:loose></a:feed>`,
    );
    expect(value).toEqual({
      other: { "xmlns:a": "urn:a" },
      loose: { feed: { other: { "b:k": "1" } } },
    });
    const xml = build("feeds", "Feed", value, { "urn:a": "b", "urn:b": "a" });
    expect(meaning(xml)).toEqual(meaning(build("feeds", "Feed", value)));
    expect(xml).toContain(`xmlns:b="urn:b"`);
  });
});

describe("values of the prefixes option", () => {
  it("can swap prefixes, and ignore namespaces the module does not have", () => {
    expect(book({ "urn:a": "b", "urn:b": "a" }, { title: "t", rating: 1 })).toContain(
      `<b:title>t</b:title><a:rating>1</a:rating>`,
    );
    expect(book({ "urn:other": "a" })).toBe(build("books", "Book", { title: "t" }));
    expect(book({ "urn:other": "not a name", [XSI]: "xsi" })).toBe(
      build("books", "Book", { title: "t" }),
    );
  });

  it.each<[string, Prefixes]>([
    ["a prefix that another namespace has", { "urn:a": "b" }],
    ["a prefix that is kept for a default namespace", { "urn:a": "", "urn:b": "a" }],
    ["another prefix kept for it", { "urn:a": "", "urn:b": "a2" }],
    ["xsi for another namespace", { "urn:a": "xsi" }],
    ["another prefix for xsi", { [XSI]: "i" }],
    ["no prefix for xsi", { [XSI]: "" }],
    ["two default namespaces", { "urn:a": "", "urn:b": "" }],
    ["two namespaces with one prefix", { "urn:a": "z", "urn:b": "z" }],
    ["xml", { "urn:a": "xml" }],
    ["xmlns", { "urn:a": "xmlns" }],
    ["a name with a colon", { "urn:a": "x:y" }],
    ["a name with a space", { "urn:a": "x y" }],
    ["a name that starts with a digit", { "urn:a": "1a" }],
  ])("throws a TypeError for %s", (_label, prefixes) => {
    expect(() => build("books", "Book", { title: "t" }, prefixes)).toThrow(TypeError);
    expect(() => build("books", "Book", { title: "t" }, prefixes)).toThrow(
      /^Invalid write options: prefixes /,
    );
  });
});

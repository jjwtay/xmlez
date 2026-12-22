/** Namespace declarations that `@xmlAnyAttribute` properties keep, in documents that are read and built again. */

import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject, type LoadedModule, type TestProject } from "./helpers.js";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const XMLNS = "http://www.w3.org/2000/xmlns/";

/** `keeper` keeps its attributes and `loose` does not; both have the same children. */
const MODEL = `
import type { XmlNode } from "@xmlez/adapter";

/** @xmlNamespace urn:a a */
interface Content {
  x?: X;
  m?: Middle;
  /** @xmlNamespace */
  local?: string;
  shape?: (Circle | Plain)[];
}

/**
 * @xmlRoot keeper
 * @xmlNamespace urn:a a
 */
export interface Keeper extends Content {
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}

/**
 * @xmlRoot loose
 * @xmlNamespace urn:a a
 */
export interface Loose extends Content {}

/** @xmlNamespace urn:a a */
export interface Middle {
  x?: X;
}

/** @xmlNamespace urn:a a */
export interface X {
  /**
   * @xmlAttribute
   * @xmlNamespace urn:a a
   */
  own?: string;
  v?: string;
  /** @xmlNamespace urn:q q */
  w?: string;
  shape?: (Circle | Plain)[];
  x?: X;
  /** @xmlAny */
  raw?: XmlNode[];
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}

/** @xmlNamespace urn:a a */
export interface Circle {
  /** @xmlType */
  xsiType: "Circle";
  r?: number;
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}

export interface Plain {
  /** @xmlType */
  xsiType: "Plain";
}

/** @xmlRoot bare */
export interface Bare {
  item?: string;
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}
`;

/** A name with its namespace, for `prefix:local` as resolved at a node. */
function resolved(name: string, lookup: (prefix: string) => string | null): string {
  const colon = name.indexOf(":");
  const uri = lookup(colon === -1 ? "" : name.slice(0, colon)) ?? "";
  return `{${uri}}${name.slice(colon + 1)}`;
}

/** What a document says, without its prefixes and declarations; an undeclared prefix throws. */
function meaning(xml: string): unknown {
  const read = (
    element: NonNullable<ReturnType<DOMParser["parseFromString"]>["documentElement"]>,
  ): unknown => ({
    name: `{${element.namespaceURI ?? ""}}${element.localName ?? ""}`,
    attributes: Array.from(element.attributes)
      .filter((attribute) => attribute.namespaceURI !== XMLNS)
      .map((attribute) => {
        const isType = attribute.namespaceURI === XSI && attribute.localName === "type";
        return [
          `{${attribute.namespaceURI ?? ""}}${attribute.localName ?? ""}`,
          isType
            ? resolved(attribute.value, (prefix) => element.lookupNamespaceURI(prefix))
            : attribute.value,
        ].join("=");
      })
      .toSorted(),
    children: Array.from(element.childNodes).map((node) =>
      node.nodeType === 1 ? read(node as typeof element) : node.nodeValue,
    ),
  });
  const root = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
    xml,
    "text/xml",
  ).documentElement;
  if (root === null) {
    throw new Error("no root element");
  }
  return read(root);
}

/**
 * The value without the declarations its `other` properties keep, and without
 * the document's `xsi:type`, which `xsiType` says too and which is written with
 * the builder's prefix when its own is not declared.
 */
function withoutDeclarations(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withoutDeclarations);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      const kept = withoutDeclarations(item);
      const isEmptied = key === "other" && Object.keys(Object(kept)).length === 0;
      return /^(?:xmlns(?::.*)?|(?:xsi|i):type)$/.test(key) || isEmptied ? [] : [[key, kept]];
    }),
  );
}

let project: TestProject;
let generated: LoadedModule;

beforeAll(async () => {
  project = await createTestProject({ "model.ts": MODEL });
  const result = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("out.xml.ts") }),
  );
  expect(result.diagnostics).toEqual([]);
  await project.write("out.xml.ts", result.code);
  generated = await project.load("out.xml.ts");
}, 60_000);

type Root = "Keeper" | "Loose" | "Bare";

const parse = (root: Root, xml: string, options = {}): unknown =>
  generated.fn(`parse${root}`)(xml, adapter, options);
const build = (root: Root, value: unknown): string =>
  String(generated.fn(`build${root}`)(value, adapter));

describe("declarations kept by @xmlAnyAttribute", () => {
  it("generates code that type-checks under strict compiler options", () => {
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
  });

  it.each<[string, Root, string]>([
    [
      "the root binds the builder's prefix, and nothing kept uses it",
      "Keeper",
      `<b:keeper xmlns:b="urn:a" xmlns:a="urn:o"><b:x><b:v>1</b:v></b:x></b:keeper>`,
    ],
    [
      "the root binds the builder's prefix, and a kept attribute of the root uses it",
      "Keeper",
      `<b:keeper xmlns:b="urn:a" xmlns:a="urn:o" a:k="1"><b:x><b:v>1</b:v></b:x></b:keeper>`,
    ],
    [
      "the root binds the builder's prefix, and only a kept attribute below uses it",
      "Keeper",
      `<b:keeper xmlns:b="urn:a" xmlns:a="urn:o"><b:m><b:x a:k="1"/></b:m></b:keeper>`,
    ],
    [
      "a nested element binds the builder's prefix",
      "Keeper",
      `<b:keeper xmlns:b="urn:a"><b:x xmlns:a="urn:o" a:k="1" b:own="2"><b:v>1</b:v></b:x></b:keeper>`,
    ],
    [
      "a nested element binds it, and no prefix that is kept has the namespace",
      "Loose",
      `<b:loose xmlns:b="urn:a"><b:x xmlns:a="urn:o" a:k="1" b:own="2"><b:v>1</b:v><b:x a:k="3"/></b:x></b:loose>`,
    ],
    [
      "only the child keeps, and uses the builder's prefix for another namespace",
      "Loose",
      `<b:loose xmlns:b="urn:a" xmlns:a="urn:o"><b:x a:k="1"/></b:loose>`,
    ],
    [
      "a kept attribute's prefix is declared where attributes are not kept",
      "Loose",
      `<b:loose xmlns:b="urn:a" xmlns:o="urn:o"><b:x o:k="1"/></b:loose>`,
    ],
    [
      "the nearest declaration of a prefix is not the one that is kept",
      "Keeper",
      `<b:keeper xmlns:b="urn:a" xmlns:o="urn:1"><b:m xmlns:o="urn:2"><b:x o:k="1"/></b:m></b:keeper>`,
    ],
    [
      "a binding of the builder's prefix is undone further down",
      "Keeper",
      `<b:keeper xmlns:b="urn:a" xmlns:a="urn:o" a:k="0"><b:x xmlns:a="urn:a" a:k="1"><b:v>1</b:v></b:x></b:keeper>`,
    ],
    [
      "xsi:type names a type below an element that binds its prefix",
      "Loose",
      `<b:loose xmlns:b="urn:a" xmlns:xsi="${XSI}"><b:x xmlns:a="urn:o" a:k="1"><b:shape xsi:type="b:Circle"><b:r>1</b:r></b:shape></b:x></b:loose>`,
    ],
    [
      "xsi:type is kept with a prefix that is not",
      "Loose",
      `<b:loose xmlns:b="urn:a" xmlns:i="${XSI}"><b:shape i:type="b:Circle"/></b:loose>`,
    ],
    [
      "the xsi prefix has another namespace",
      "Loose",
      `<b:loose xmlns:b="urn:a" xmlns:i="${XSI}"><b:x xmlns:xsi="urn:o" xsi:k="1"><b:shape i:type="b:Circle"/></b:x></b:loose>`,
    ],
    [
      "an element in no namespace is below a kept default declaration",
      "Keeper",
      `<keeper xmlns="urn:a"><x><v>1</v></x><local xmlns="">t</local></keeper>`,
    ],
    [
      "xsi:type names a type in no namespace below a kept default declaration",
      "Keeper",
      `<b:keeper xmlns:b="urn:a" xmlns="urn:z" xmlns:xsi="${XSI}"><b:shape xmlns="" xsi:type="Plain"/></b:keeper>`,
    ],
    [
      "raw content is beside a kept attribute with the builder's prefix",
      "Loose",
      `<b:loose xmlns:b="urn:a" xmlns:a="urn:o"><b:x a:k="1"><a:raw a:z="1"/><b:unknown/></b:x></b:loose>`,
    ],
  ])("mean the same when built again: %s", (_label, root, xml) => {
    const value = parse(root, xml);
    const written = build(root, value);
    expect(meaning(written)).toEqual(meaning(xml));
    const again = parse(root, written);
    expect(withoutDeclarations(again)).toEqual(withoutDeclarations(value));
    // The first round trip can add declarations; further ones change nothing.
    const second = build(root, again);
    expect(second).toBe(written);
    expect(build(root, parse(root, second))).toBe(written);
  });

  it("replace the old namespace of a document that is read through an alias", () => {
    const options = { namespaceAliases: { "urn:old": "urn:a" } };
    for (const xml of [
      `<a:keeper xmlns:a="urn:old"><a:x><a:v>1</a:v></a:x></a:keeper>`,
      `<keeper xmlns="urn:old"><x><v>1</v></x></keeper>`,
    ]) {
      const written = build("Keeper", parse("Keeper", xml, options));
      expect(meaning(written)).toEqual(meaning(xml.replace("urn:old", "urn:a")));
      expect(parse("Keeper", written)).toMatchObject({ x: { v: "1" } });
    }
  });

  it("reuse a prefix that already has the namespace, and make one only without", () => {
    expect(
      build(
        "Keeper",
        parse("Keeper", `<b:keeper xmlns:b="urn:a" xmlns:a="urn:o"><b:x a:k="1"/></b:keeper>`),
      ),
    ).toBe(
      `<b:keeper xmlns:a="urn:o" xmlns:xsi="${XSI}" xmlns:q="urn:q" xmlns:b="urn:a"><b:x a:k="1"/></b:keeper>`,
    );
    expect(
      build(
        "Loose",
        parse("Loose", `<b:loose xmlns:b="urn:a" xmlns:a="urn:o"><b:x a:k="1"/></b:loose>`),
      ),
    ).toBe(
      `<a:loose xmlns:a="urn:a" xmlns:xsi="${XSI}" xmlns:q="urn:q"><a1:x xmlns:a1="urn:a" xmlns:a="urn:o" a:k="1"/></a:loose>`,
    );
  });

  it("are added to a value only when nothing that is written has them", () => {
    // The root keeps xmlns:o, so the child needs no entry of its own.
    expect(
      parse(
        "Keeper",
        `<a:keeper xmlns:a="urn:a" xmlns:o="urn:o"><a:x o:k="1"/><a:m><a:x o:k="2"/></a:m></a:keeper>`,
      ),
    ).toEqual({
      x: { other: { "o:k": "1" } },
      m: { x: { other: { "o:k": "2" } } },
      other: { "xmlns:a": "urn:a", "xmlns:o": "urn:o" },
    });
    expect(
      parse(
        "Loose",
        `<a:loose xmlns:a="urn:a" xmlns:o="urn:o" xmlns:xsi="${XSI}"><a:x o:k="1" xml:lang="en" xsi:nil="false"/></a:loose>`,
      ),
    ).toEqual({
      // The builder declares xsi itself.
      x: { other: { "xmlns:o": "urn:o", "o:k": "1", "xml:lang": "en", "xsi:nil": "false" } },
    });
  });

  it("are written as before when they do not get in the way", () => {
    const declared = `xmlns:a="urn:a" xmlns:xsi="${XSI}" xmlns:q="urn:q"`;
    expect(
      build("Keeper", {
        x: {
          // Nothing below is written with the prefix q.
          other: { "xmlns:q": "urn:o", "t:k": "1", "xmlns:t": "urn:t" },
        },
        other: { xmlns: "urn:z", n: "1" },
      }),
    ).toBe(
      `<a:keeper ${declared} xmlns="urn:z" n="1"><a:x xmlns:q="urn:o" t:k="1" xmlns:t="urn:t"/></a:keeper>`,
    );
    // The type has no namespace and matches names as written, whatever the default one is.
    const bare = `<bare xmlns="urn:z"><item>1</item></bare>`;
    expect(build("Bare", parse("Bare", bare))).toBe(
      `<bare ${declared} xmlns="urn:z"><item>1</item></bare>`,
    );
  });

  it("are kept for attributes in a module whose types have no namespaces", async () => {
    const plain = await createTestProject({
      "model.ts": `/** @xmlRoot list */
export interface List {
  item: Item;
}
export interface Item {
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}`,
    });
    const { code } = plain.withProgram(["model.ts"], (program) =>
      generateFromProgram(program, { outFile: plain.file("out.xml.ts") }),
    );
    await plain.write("out.xml.ts", code);
    expect(plain.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
    const module = await plain.load("out.xml.ts");
    const value = module.fn("parseList")(`<list xmlns:o="urn:o"><item o:k="1"/></list>`, adapter);
    expect(value).toEqual({ item: { other: { "xmlns:o": "urn:o", "o:k": "1" } } });
    expect(module.fn("buildList")(value, adapter)).toBe(
      `<list><item xmlns:o="urn:o" o:k="1"/></list>`,
    );
  });
});

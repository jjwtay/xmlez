/** Names that every JavaScript object inherits, such as `toString`, in types and in documents. */

import { XmlDataError } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";

/** The names of `Object.prototype`. `__proto__` cannot be the name of an element for this adapter. */
const NAMES = Object.getOwnPropertyNames(Object.prototype).filter((name) => name !== "__proto__");

async function parserOf(source: string, more = "") {
  const project = await createTestProject({ "model.ts": source, "more.ts": more });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return {
    parse: (xml: string, options?: object): unknown => module.fn("parseR")(xml, adapter, options),
    build: (value: unknown, options?: object): string =>
      String(module.fn("buildR")(value, adapter, options)),
  };
}

const properties = (tag: string, type: string, mark = "?"): string =>
  `/** @xmlRoot r */\nexport interface R {\n${NAMES.map((name) => `  ${tag}\n  ${name}${mark}: ${type};`).join("\n")}\n}`;

describe("a property with an inherited name", () => {
  it.each(["string", "number", "boolean", "string[]"])(
    "is left out when the attribute is absent: %s",
    async (type) => {
      const { parse, build } = await parserOf(properties("/** @xmlAttribute */", type));
      expect(Object.keys(Object(parse("<r/>")))).toEqual([]);
      expect(build(parse("<r/>"))).toBe("<r/>");
      expect(build({})).toBe("<r/>");
    },
  );

  it("is left out when the element is absent", async () => {
    const { parse, build } = await parserOf(properties("/** */", "string"));
    expect(Object.keys(Object(parse("<r/>")))).toEqual([]);
    expect(build({})).toBe("<r/>");
  });

  it("is read and written when it is there", async () => {
    const { parse, build } = await parserOf(properties("/** @xmlAttribute */", "string"));
    const xml = `<r ${NAMES.map((name) => `${name}="1"`).join(" ")}/>`;
    expect(Object.entries(Object(parse(xml)))).toEqual(NAMES.map((name) => [name, "1"]));
    expect(build(parse(xml))).toBe(xml);
  });

  it("is an error when it is required and absent", async () => {
    const { parse } = await parserOf(properties("/** @xmlAttribute */", "string", ""));
    expect(() => parse("<r/>")).toThrow(`/r/@${NAMES[0]}: missing required value`);
  });

  it("is read and written when it is __proto__", async () => {
    const { parse, build } = await parserOf(
      "/** @xmlRoot r */\nexport interface R {\n  /** @xmlAttribute p */\n  __proto__?: string;\n}",
    );
    const value = parse('<r p="1"/>');
    expect(Object.entries(Object(value))).toEqual([["__proto__", "1"]]);
    expect(build(value)).toBe('<r p="1"/>');
    expect(build(parse("<r/>"))).toBe("<r/>");
  });

  describe("in an instance of a class", () => {
    const MODEL = `/** @xmlRoot r */
export interface R {
  /** @xmlAttribute */
  constructor?: string;
  /** @xmlAttribute */
  toString?: string;
  /** @xmlAttribute */
  other?: string;
}`;

    it("is not the class or a method", async () => {
      const { build } = await parserOf(MODEL);
      class Plain {
        other = "1";
      }
      class WithMethod extends Plain {
        override toString(): string {
          return "a";
        }
      }
      expect(build(new Plain())).toBe('<r other="1"/>');
      expect(build(new WithMethod())).toBe('<r other="1"/>');
    });

    it("can be a getter, also an inherited one", async () => {
      const { build } = await parserOf(MODEL);
      class WithGetters {
        // A name that every object has cannot be declared with another type.
        get other(): string {
          return "1";
        }
      }
      Object.defineProperty(WithGetters.prototype, "toString", { get: () => "a" });
      class Inherits extends WithGetters {}
      expect(build(new WithGetters())).toBe('<r toString="a" other="1"/>');
      expect(build(new Inherits())).toBe('<r toString="a" other="1"/>');
    });
  });
});

describe("a document with an inherited name", () => {
  const UNION = `
/** @xmlRoot r */
export interface R {
  s?: A | B;
}
export interface A {
  /** @xmlType */
  type: "A";
  a?: string;
}
export interface B {
  /** @xmlType */
  type?: "B";
  b?: string;
}`;

  it.each([...NAMES, "__proto__"])("is an unknown xsi:type: %s", async (name) => {
    const { parse } = await parserOf(UNION);
    const read = (): unknown => parse(`<r xmlns:xsi="${XSI}"><s xsi:type="${name}"/></r>`);
    expect(read).toThrow(XmlDataError);
    expect(read).toThrow(`/r/s: unknown xsi:type "${name}"`);
  });

  it("is a prefix that is not declared", async () => {
    const { parse } = await parserOf("/** @xmlRoot r */\nexport interface R {\n  a?: string;\n}");
    const reports: unknown[] = [];
    const onReport = (report: unknown): number => reports.push(report);
    expect(parse("<r><toString:a>1</toString:a></r>", { onReport })).toEqual({});
    expect(reports).toMatchObject([
      { name: "toString:a", message: 'unknown element: the prefix "toString" is not declared' },
    ]);
  });

  it("is kept as a prefix in raw content", async () => {
    const { parse, build } = await parserOf(`import type { XmlNode } from "@xmlez/adapter";
/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
  /** @xmlAny */
  any?: XmlNode[];
  /** @xmlAnyAttribute */
  rest?: Record<string, string>;
}`);
    for (const xml of [
      '<a:r xmlns:a="urn:a" xmlns:toString="urn:t" toString:b="1"><toString:c toString:d="2"/></a:r>',
      '<a:r xmlns:a="urn:a"><toString:c toString:d="2"/></a:r>',
    ]) {
      const value = parse(xml);
      expect(parse(build(value))).toEqual(value);
      expect(build(value)).not.toContain("function");
      const renamed = build(value, { prefixes: { "urn:a": "" } });
      expect(renamed).not.toContain("function");
      expect(renamed).toContain("<toString:c");
    }
  });
});

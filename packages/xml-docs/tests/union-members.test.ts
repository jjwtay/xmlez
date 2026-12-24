/** Unions with several members for one element, told apart by `xsi:type` and `xsi:nil`. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { extractModel, generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';

/** `<a>` with a number: as it is, as the type `Big`, and nil. */
const MEMBERS = `
export interface A {
  /** @xmlKind */
  kind: "a";
  /** @xmlType */
  xsiType?: "Num";
  /** @xmlText */
  value: number;
}
export interface ABig {
  /** @xmlKind */
  kind: "a";
  /** @xmlType */
  xsiType: "Big";
  /** @xmlAttribute */
  unit: string;
  /** @xmlText */
  value: number;
}
export interface ANil {
  /** @xmlKind */
  kind: "a";
  /** @xmlNil */
  nil: true;
}
export interface B {
  /** @xmlKind */
  kind: "b";
  /** @xmlText */
  value: string;
}
`;

const rootOf = (property: string): string => `
/** @xmlRoot r */
export interface R {
  ${property}
}
`;

async function generated(source: string) {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  await project.write("model.xml.ts", code);
  return { project, messages: diagnostics.map(({ message }) => message) };
}

/** Compiles the types and their parser, and gives a function that reads and writes a document. */
async function parserOf(source: string) {
  const { project, messages } = await generated(source);
  expect(messages).toEqual([]);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return (xml: string, options?: object): { readonly value: unknown; readonly xml: string } => {
    const value = module.fn("parseR")(xml, adapter, options);
    return { value, xml: String(module.fn("buildR")(value, adapter)) };
  };
}

const messagesOf = async (source: string): Promise<readonly string[]> =>
  (await generated(source)).messages;

describe("a union with several members for one element", () => {
  it("chooses them by xsi:nil and xsi:type, and keeps their order", async () => {
    const read = await parserOf(MEMBERS + rootOf("items: (A | ABig | ANil | B)[];"));
    const xml = `<r ${XSI}><a xsi:type="Big" unit="m">1</a><b>x</b><a xsi:nil="true"/><a>2</a><a xsi:type="Num">3</a></r>`;
    const result = read(xml);
    expect(result.value).toEqual({
      items: [
        { kind: "a", xsiType: "Big", unit: "m", value: 1 },
        { kind: "b", value: "x" },
        { kind: "a", nil: true },
        { kind: "a", value: 2 },
        { kind: "a", xsiType: "Num", value: 3 },
      ],
    });
    expect(result.xml).toBe(xml);
  });

  it("can be a single value, and mixed content", async () => {
    const single = await parserOf(MEMBERS + rootOf("item?: A | ABig | ANil | B;"));
    const mixed = await parserOf(MEMBERS + rootOf("content: (string | A | ABig | ANil)[];"));
    for (const xml of [
      `<r ${XSI}><a xsi:type="Big" unit="m">1</a></r>`,
      `<r ${XSI}><a xsi:nil="true"/></r>`,
    ]) {
      expect(single(xml).xml).toBe(xml);
      expect(mixed(xml.replace("<a", "x<a")).xml).toBe(xml.replace("<a", "x<a"));
    }
  });

  it.each<[string, string, unknown]>([
    ["a type", `<a xsi:type="Big" xsi:nil="true"/>`, null],
    ["an unknown type", `<a xsi:type="Nope" xsi:nil="true"/>`, null],
    ["1, with spaces", `<a xsi:nil=" 1 "/>`, null],
    ["false", `<a xsi:nil="false">4</a>`, 4],
  ])("looks at xsi:nil first, as for an element on its own: %s", async (_label, element, value) => {
    const xml = `<r ${XSI}>${element}</r>`;
    const alone = await parserOf(
      MEMBERS.replaceAll(/\s+\/\*\* @xmlKind \*\/\s+kind: "\w";/g, "") +
        rootOf("a: (A | ABig | null)[];"),
    );
    expect(alone(xml).value).toEqual({ a: [value === null ? null : { value }] });
    const union = await parserOf(MEMBERS + rootOf("items: (A | ABig | ANil | B)[];"));
    expect(union(xml).value).toEqual({
      items: [value === null ? { kind: "a", nil: true } : { kind: "a", value }],
    });
  });

  it("does not leave out a nil member as an empty value", async () => {
    const read = await parserOf(MEMBERS + rootOf("items: (A | ANil | B)[];"));
    const options = { emptyScalars: "absent" };
    expect(read(`<r ${XSI}><a xsi:nil="true"/><a/><a>1</a></r>`, options).value).toEqual({
      items: [
        { kind: "a", nil: true },
        { kind: "a", value: 1 },
      ],
    });
  });

  it("fails for an unknown xsi:type, and for none when every member needs one", async () => {
    const read = await parserOf(MEMBERS + rootOf("items: (A | ABig | B)[];"));
    expect(() => read(`<r ${XSI}><a xsi:type="Nope">1</a></r>`)).toThrow(
      '/r/a[0]: unknown xsi:type "Nope"',
    );
    const typed = await parserOf(
      MEMBERS.replace("xsiType?", "xsiType") + rootOf("items: (A | ABig | B)[];"),
    );
    expect(() => typed("<r><a>1</a></r>")).toThrow("/r/a[0]: missing xsi:type");
  });

  it("reads only nil elements when there is no other member", async () => {
    const read = await parserOf(MEMBERS + rootOf("items: (ANil | B)[];"));
    const xml = `<r ${XSI}><a xsi:nil="true"/></r>`;
    expect(read(xml).xml).toBe(xml);
    expect(() => read("<r><a>1</a></r>")).toThrow("/r/a[0]: expected xsi:nil");
  });

  it("matches types and elements by namespace", async () => {
    const source = (MEMBERS + rootOf("items: (A | ABig | ANil)[];"))
      .replaceAll("export interface", "/** @xmlNamespace urn:n n */\nexport interface")
      .replace(
        "/** @xmlRoot r */\n/** @xmlNamespace urn:n n */",
        "/**\n * @xmlRoot r\n * @xmlNamespace urn:n n\n */",
      );
    const read = await parserOf(source);
    const { value } = read(
      `<r xmlns="urn:n" ${XSI} xmlns:q="urn:n"><a xsi:type="q:Big" unit="m">1</a><a xsi:nil="1"/></r>`,
    );
    expect(value).toEqual({
      items: [
        { kind: "a", xsiType: "Big", unit: "m", value: 1 },
        { kind: "a", nil: true },
      ],
    });
  });

  it("lets a program tell them apart", async () => {
    const { project } = await generated(MEMBERS + rootOf("items: (A | ABig | ANil | B)[];"));
    await project.write(
      "use.ts",
      `import type { R } from "./model.js";
export const texts = (r: R): string[] =>
  r.items.map((item) => {
    if (item.kind === "b") return item.value;
    if ("nil" in item) return "nil";
    return item.xsiType === "Big" ? item.unit : String(item.value);
  });
`,
    );
    expect(project.typeErrors(["use.ts"])).toEqual([]);
  });
});

describe("a union whose members all have @xmlKind and @xmlType", () => {
  it("names the elements by the kind, and not by the property", async () => {
    const source = MEMBERS + rootOf("item: A | ABig;");
    const read = await parserOf(source);
    const xml = `<r ${XSI}><a xsi:type="Big" unit="m">1</a></r>`;
    expect(read(xml).xml).toBe(xml);
  });
});

describe("the model of such a union", () => {
  it("says what tells the members apart", async () => {
    const project = await createTestProject({
      "model.ts": MEMBERS + rootOf("items: (A | ANil | B)[];"),
    });
    const { model } = project.withProgram(["model.ts"], (program) => extractModel(program));
    const fieldsOf = (name: string) => model.types.find((type) => type.name === name)?.fields ?? [];
    expect(fieldsOf("R")).toMatchObject([
      {
        kind: "choice",
        members: [
          {
            typeName: "A",
            kind: "a",
            xsiType: { property: "xsiType", value: "Num", optional: true },
            nil: undefined,
          },
          { typeName: "ANil", kind: "a", xsiType: undefined, nil: "nil" },
          { typeName: "B", kind: "b", xsiType: undefined, nil: undefined },
        ],
      },
    ]);
    expect(fieldsOf("ANil")).toMatchObject([{ kind: "kind" }, { kind: "nil", property: "nil" }]);
  });
});

/** `A` as another type, with a change. */
const variant = (from: string, to: string): string =>
  (/export interface A \{[^]*?\n\}/.exec(MEMBERS)?.[0] ?? "")
    .replace("interface A ", "interface A2 ")
    .replace(from, to);

describe("diagnostics", () => {
  it.each<[string, string, string]>([
    [
      "without @xmlType",
      variant('  /** @xmlType */\n  xsiType?: "Num";\n', ""),
      'Union members share the @xmlKind "a"',
    ],
    [
      "with the same type",
      variant("xsiType?", "xsiType"),
      'Union members share the @xmlType "Num"',
    ],
    [
      "with two optional types",
      variant('"Num"', '"Other"'),
      "Only one member of an @xmlType union may have an optional @xmlType property",
    ],
    [
      "with another property",
      variant('xsiType?: "Num"', 'typeName: "Other"'),
      "Union members must use the same @xmlType property",
    ],
    [
      "with another element name",
      variant("@xmlKind", "@xmlKind other").replace('xsiType?: "Num"', 'xsiType: "Other"'),
      'Union members share the @xmlKind "a"',
    ],
    [
      "with another kind",
      variant('@xmlKind */\n  kind: "a"', '@xmlKind a */\n  kind: "a2"'),
      'Union members share the element name "a"',
    ],
  ])("are given for members of one element %s", async (_label, member, message) => {
    expect(await messagesOf(`${MEMBERS}${member}${rootOf("items: (A | A2 | B)[];")}`)).toEqual([
      message,
    ]);
  });

  it("are given for two nil members", async () => {
    const second = "export interface ANil2 extends ANil {}";
    expect(await messagesOf(`${MEMBERS}${second}${rootOf("items: (ANil | ANil2)[];")}`)).toEqual([
      'Union members share the @xmlKind "a"',
    ]);
  });

  it.each(["nil: boolean;", "nil?: true;", 'nil: "true";'])(
    "are given for @xmlNil on %s",
    async (property) => {
      expect(
        await messagesOf(MEMBERS.replace("nil: true;", property) + rootOf("items: (ANil | B)[];")),
      ).toContain("@xmlNil requires a property of type true that is not optional");
    },
  );

  it("are given for @xmlNil without @xmlKind", async () => {
    const source = `
/** @xmlRoot r */
export interface R {
  /** @xmlNil */
  nil: true;
}
`;
    expect(await messagesOf(source)).toEqual([
      "@xmlNil requires an @xmlKind property in the same type, or a union with the type of the element",
    ]);
  });
});

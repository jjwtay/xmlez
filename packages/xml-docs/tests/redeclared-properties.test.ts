/** Properties that a type and the type it extends both declare, in interfaces, intersections and classes. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { extractModel, generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const STYLES = ["interface", "type", "class"] as const;
type Style = (typeof STYLES)[number];

interface Declaration {
  /** JSDoc lines of the type. */
  readonly tags?: readonly string[];
  /** Members, each with its JSDoc. */
  readonly members: readonly string[];
}

const docOf = (tags: readonly string[]): string =>
  tags.length === 0 ? "" : `/**\n${tags.map((tag) => ` * ${tag}\n`).join("")} */\n`;

/** `B`, and `R` that extends it, in a style. */
function sourceOf(style: Style, base: Declaration, own: Declaration): string {
  const declare = (name: string, { tags = [], members }: Declaration, parent?: string): string => {
    const body = `{\n${members.join("\n")}\n}`;
    switch (style) {
      case "interface":
        return `${docOf(tags)}export interface ${name}${parent === undefined ? "" : ` extends ${parent}`} ${body}`;
      case "type":
        return `${docOf(tags)}export type ${name} = ${parent === undefined ? "" : `${parent} & `}${body};`;
      case "class": {
        const fields = members.map((member) => member.replace(/(\w+\??:[^;]*;)$/, "declare $1"));
        const heritage = parent === undefined ? "" : ` extends ${parent}`;
        const call = parent === undefined ? "" : "super(init); ";
        return `${docOf(tags)}export class ${name}${heritage} {\n${fields.join("\n")}\nconstructor(init: ${name}) { ${call}Object.assign(this, init); }\n}`;
      }
    }
  };
  return [
    `import type { XmlNode } from "@xmlez/adapter";`,
    `export type Nodes = XmlNode[];`,
    declare("B", base),
    declare("R", { ...own, tags: ["@xmlRoot r", ...(own.tags ?? [])] }, "B"),
  ].join("\n");
}

async function roundTrip(source: string, xml: string): Promise<{ value: unknown; xml: string }> {
  const project = await createTestProject({ "model.ts": source });
  const result = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("out.xml.ts") }),
  );
  expect(result.diagnostics).toEqual([]);
  await project.write("out.xml.ts", result.code);
  const module = await project.load("out.xml.ts");
  const value = module.fn("parseR")(xml, adapter);
  return { value: { ...Object(value) }, xml: String(module.fn("buildR")(value, adapter)) };
}

const ANY = "/** @xmlAny */\ncontent?: Nodes;";
const OTHER = "/** @xmlAnyAttribute */\nother?: Record<string, string>;";

describe.each(STYLES)("a property that the base type declares too, with style %s", (style) => {
  it.each<[string, Declaration, Declaration, string]>([
    [
      "raw content",
      { members: ["a?: string;", ANY] },
      { members: ["b?: string;", ANY] },
      `<r><a>1</a><b>2</b><x/></r>`,
    ],
    [
      "raw content before an element",
      { members: ["a?: string;", ANY] },
      { members: [ANY, "b?: string;"] },
      `<r><a>1</a><x/><b>2</b></r>`,
    ],
    [
      "any attributes",
      { members: ["a?: string;", OTHER] },
      { members: ["b?: string;", OTHER] },
      `<r k="1"><a>1</a><b>2</b></r>`,
    ],
    [
      "an attribute",
      { members: ["/** @xmlAttribute */\nk?: string;"] },
      { members: ["/** @xmlAttribute */\nk?: string;"] },
      `<r k="1"/>`,
    ],
    [
      "an element with another name",
      { members: ["/** @xmlElement old */\nx?: string;"] },
      { members: ["/** @xmlElement new */\nx?: string;"] },
      `<r><new>1</new></r>`,
    ],
    [
      "an element in another namespace",
      { tags: ["@xmlNamespace urn:b b"], members: ["x?: string;"] },
      { tags: ["@xmlNamespace urn:r r"], members: ["x?: string;", "y?: string;"] },
      `<r:r xmlns:r="urn:r"><r:x>1</r:x><r:y>2</r:y></r:r>`,
    ],
    [
      "an element after others",
      { members: ["x?: string;", "z?: string;"] },
      { members: ["y?: string;", "x?: string;"] },
      `<r><z>1</z><y>2</y><x>3</x></r>`,
    ],
  ])("reads and writes %s", async (_label, base, own, xml) => {
    expect((await roundTrip(sourceOf(style, base, own), xml)).xml).toBe(xml);
  });
});

describe("a property that both types of an intersection declare", () => {
  it("has the namespace, documentation and tags of the last declaration", async () => {
    const source = sourceOf(
      "type",
      {
        tags: ["@xmlNamespace urn:b b"],
        members: ["/** Of the base.\n * @minLength 1 */\nx?: string;"],
      },
      {
        tags: ["@xmlNamespace urn:r r"],
        members: ["/** Its own.\n * @maxLength 9 */\nx?: string;"],
      },
    );
    const project = await createTestProject({ "model.ts": source });
    const { model } = project.withProgram(["model.ts"], (program) => extractModel(program));
    const field = model.types
      .find((type) => type.name === "R")
      ?.fields.find((candidate) => candidate.property === "x");
    expect(field).toMatchObject({
      declaredBy: "R",
      doc: "Its own.",
      annotations: [{ name: "maxLength", text: "9" }],
      namespace: { uri: "urn:r", prefix: "r" },
    });
  });

  it("has the place of its last declaration when the types are unrelated", async () => {
    const source = `
export interface A { x?: string; w?: string; z?: string }
export interface B { y?: string; x?: string; v?: string; z?: string }
/** @xmlRoot r */
export type R = A & B & { u?: string };
`;
    const xml = `<r><w>1</w><y>2</y><x>3</x><v>4</v><z>5</z><u>6</u></r>`;
    expect((await roundTrip(source, xml)).xml).toBe(xml);
  });

  it("comes before the type's own when the last type to declare it has nothing else", async () => {
    const source = `
export interface A { x?: string; w?: string }
export interface B { x?: string }
/** @xmlRoot r */
export type R = A & B & { u?: string };
`;
    const xml = `<r><w>1</w><x>2</x><u>3</u></r>`;
    expect((await roundTrip(source, xml)).xml).toBe(xml);
  });

  it("is not a problem when two types inherit it from the same one", async () => {
    const source = `
export interface I {
  /** @xmlAttribute */
  id?: string;
}
export interface P extends I { p?: string }
export interface Q extends I { q?: string }
/** @xmlRoot r */
export type R = P & Q;
`;
    const xml = `<r id="1"><p>2</p><q>3</q></r>`;
    expect((await roundTrip(source, xml)).xml).toBe(xml);
  });

  it("keeps the type of both, which has to be one that can be read", async () => {
    const source = sourceOf("type", { members: ["x: string;"] }, { members: ["x: string[];"] });
    const project = await createTestProject({ "model.ts": source });
    const { diagnostics } = project.withProgram(["model.ts"], (program) =>
      generateFromProgram(program, { outFile: project.file("out.xml.ts") }),
    );
    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "Unsupported type 'string & string[]'",
    ]);
  });
});

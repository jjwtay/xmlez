/** Integers that a `number` cannot hold: `bigint` and `@xmlInteger`. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { extractModel, generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

/** 2^53 + 1, which `number` changes to 2^53. */
const INEXACT = "9007199254740993";
/** Beyond the safe integers, but held exactly. */
const EXACT = "1000000000000000000000";
const HUGE = `1${"0".repeat(400)}`;
const ROUND = { inexactIntegers: "round" };

const rootOf = (properties: string, more = ""): string => `
${more}
/** @xmlRoot r */
export interface R {
  ${properties}
}
`;

async function generated(source: string) {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  await project.write("model.xml.ts", code);
  return { project, code, messages: diagnostics.map(({ message }) => message) };
}

/** Compiles the types and their parser, and gives functions that read and write a document. */
async function parserOf(source: string) {
  const { project, messages } = await generated(source);
  expect(messages).toEqual([]);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return {
    parse: (xml: string, options?: object): unknown => module.fn("parseR")(xml, adapter, options),
    build: (value: unknown): string =>
      String(module.fn("buildR")(value, adapter)).replace(/ xmlns:xsi="[^"]*"/, ""),
  };
}

/** The places a scalar can be in, with a document that has `text` there and the value read from it. */
type Place = readonly [
  label: string,
  property: (type: string, tag: string) => string,
  xml: (text: string) => string,
  value: (item: unknown) => unknown,
  path: string,
];

const PLACES: readonly Place[] = [
  [
    "an attribute",
    (type, tag) => `/** @xmlAttribute ${tag} */ n: ${type};`,
    (text) => `<r n="${text}"/>`,
    (item) => ({ n: item }),
    "/r/@n",
  ],
  [
    "an element",
    (type, tag) => `/** ${tag} */ n: ${type};`,
    (text) => `<r><n>${text}</n></r>`,
    (item) => ({ n: item }),
    "/r/n",
  ],
  [
    "the text",
    (type, tag) => `/** @xmlText ${tag} */ n: ${type};`,
    (text) => `<r>${text}</r>`,
    (item) => ({ n: item }),
    "/r",
  ],
  [
    "a repeated element",
    (type, tag) => `/** ${tag} */ n: (${type})[];`,
    (text) => `<r><n>${text}</n></r>`,
    (item) => ({ n: [item] }),
    "/r/n[0]",
  ],
  [
    "a nillable element",
    (type, tag) => `/** ${tag} */ n: ${type} | null;`,
    (text) => `<r><n>${text}</n></r>`,
    (item) => ({ n: item }),
    "/r/n",
  ],
  [
    "an @xmlList",
    (type, tag) => `/** @xmlList ${tag} */ n: (${type})[];`,
    (text) => `<r><n><item>${text}</item></n></r>`,
    (item) => ({ n: [item] }),
    "/r/n/item[0]",
  ],
  [
    "a list attribute",
    (type, tag) => `/** @xmlAttribute ${tag} */ n: (${type})[];`,
    (text) => `<r n="1 ${text}"/>`,
    (item) => ({ n: [typeof item === "bigint" ? 1n : 1, item] }),
    "/r/@n[1]",
  ],
  [
    "@xmlTokens",
    (type, tag) => `/** @xmlTokens ${tag} */ n: (${type})[];`,
    (text) => `<r><n>1 ${text}</n></r>`,
    (item) => ({ n: [typeof item === "bigint" ? 1n : 1, item] }),
    "/r/n[1]",
  ],
];

/** Two types for a union of elements. */
const KINDS = ["A", "B"]
  .map(
    (name) => `export interface ${name} {
  /** @xmlKind */ kind: "${name}";
  /** @xmlText */ value: string;
}`,
  )
  .join("\n");

const messageOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "no error";
};

describe("bigint", () => {
  it.each(PLACES)("keeps every digit in %s", async (_label, property, xml, value) => {
    const { parse, build } = await parserOf(rootOf(property("bigint", "")));
    for (const text of [INEXACT, `-${INEXACT}`, HUGE, "0"]) {
      expect(parse(xml(text))).toEqual(value(BigInt(text)));
      expect(build(parse(xml(text)))).toBe(xml(text));
    }
  });

  it.each(PLACES)("works with string literals in %s", async (_label, property, xml, value) => {
    const { parse, build } = await parserOf(rootOf(property(`bigint | "all"`, "")));
    for (const [text, item] of [
      [INEXACT, BigInt(INEXACT)],
      ["all", "all"],
    ] as const) {
      const expected = value(item);
      expect(build(parse(xml(text)))).toBe(xml(text));
      if (typeof item === "bigint") {
        expect(parse(xml(text))).toEqual(expected);
      }
    }
    expect(messageOf(() => parse(xml("some")))).toContain(
      'expected an integer or one of "all", got "some"',
    );
  });

  it("reads the lexical forms of xs:integer only", async () => {
    const { parse } = await parserOf(rootOf("n: bigint;"));
    const read = (text: string): unknown => parse(`<r><n>${text}</n></r>`);
    expect(read(" \n\t+5 ")).toEqual({ n: 5n });
    expect(read("-007")).toEqual({ n: -7n });
    expect(read("-0")).toEqual({ n: 0n });
    for (const text of ["", " ", "1.0", "1e3", "0x10", "0b1", "+", "1 2", "\u00A05", "INF", "5n"]) {
      expect(messageOf(() => read(text))).toBe(`/r/n: expected an integer, got "${text}"`);
    }
  });

  it("is left out when it is empty and optional, with emptyScalars", async () => {
    const { parse } = await parserOf(
      rootOf(`/** @xmlAttribute */ a?: bigint; n?: bigint; m: bigint[]; o?: bigint | "all";`),
    );
    expect(parse(`<r a=""><n/><m> </m><m>1</m><o/></r>`, { emptyScalars: "absent" })).toEqual({
      m: [1n],
    });
  });

  it("cannot be combined with number", async () => {
    expect((await generated(rootOf("n: bigint | number;"))).messages).toEqual([
      expect.stringMatching(/^Unsupported type/),
    ]);
  });
});

describe("@xmlInteger", () => {
  it.each(PLACES)(
    "reports what number would change in %s",
    async (_l, property, xml, value, path) => {
      const { parse, build } = await parserOf(rootOf(property("number", "@xmlInteger")));
      const error = `${path}: ${INEXACT} cannot be read exactly as a number`;
      expect(messageOf(() => parse(xml(INEXACT)))).toBe(error);
      expect(messageOf(() => parse(xml(INEXACT), { inexactIntegers: "error" }))).toBe(error);
      // What is read with the option is written so that it can be read without it.
      expect(parse(xml(INEXACT), ROUND)).toEqual(value(9007199254740992));
      expect(build(parse(xml(INEXACT), ROUND))).toBe(xml("9007199254740992"));
      expect(parse(xml("9007199254740992"))).toEqual(value(9007199254740992));
      // Digits, not an exponent.
      expect(parse(xml(EXACT))).toEqual(value(1e21));
      expect(build(parse(xml(EXACT)))).toBe(xml(EXACT));
    },
  );

  it.each(PLACES)("works with string literals in %s", async (_label, property, xml) => {
    const { parse, build } = await parserOf(
      rootOf(property(`number | "all" | "${INEXACT}00"`, "@xmlInteger")),
    );
    expect(messageOf(() => parse(xml(INEXACT)))).toContain("cannot be read exactly as a number");
    // A literal is not a number, whatever it looks like.
    for (const text of ["all", `${INEXACT}00`, EXACT, "7"]) {
      expect(build(parse(xml(text)))).toBe(xml(text));
    }
  });

  it("reads everything else as a number without the tag", async () => {
    const { parse, build } = await parserOf(rootOf("/** @xmlInteger */ n: number;"));
    const read = (text: string): unknown => parse(`<r><n>${text}</n></r>`);
    expect(read("1.5")).toEqual({ n: 1.5 });
    expect(build(read("1.5"))).toBe("<r><n>1.5</n></r>");
    expect(read(" +5 ")).toEqual({ n: 5 });
    expect(read("1e3")).toEqual({ n: 1000 });
    expect(messageOf(() => read("x"))).toBe('/r/n: expected a number, got "x"');
    expect(messageOf(() => read("NaN"))).toBe('/r/n: expected a finite number, got "NaN"');
  });

  it("shows an integer with spaces or a sign without the spaces", async () => {
    const { parse } = await parserOf(rootOf("/** @xmlInteger */ n: number;"));
    expect(messageOf(() => parse(`<r><n> -${INEXACT}\n</n></r>`))).toBe(
      `/r/n: -${INEXACT} cannot be read exactly as a number`,
    );
  });

  it("does not round to infinity", async () => {
    const { parse } = await parserOf(rootOf("/** @xmlInteger */ n: number;"));
    expect(messageOf(() => parse(`<r><n>${HUGE}</n></r>`, ROUND))).toBe(
      `/r/n: ${HUGE} cannot be read exactly as a number`,
    );
  });

  it("does not apply to a number without the tag", async () => {
    const { parse, build } = await parserOf(rootOf("n: number;"));
    expect(parse(`<r><n>${INEXACT}</n></r>`)).toEqual({ n: 9007199254740992 });
    expect(parse("<r><n>12345678901234567890</n></r>")).toEqual({ n: 12345678901234567000 });
    expect(build({ n: 12345678901234567000 })).toBe("<r><n>12345678901234567000</n></r>");
  });

  it("is kept by a type that extends another", async () => {
    const { parse } = await parserOf(`
export interface Base {
  /** @xmlInteger */
  n: number;
}
/** @xmlRoot r */
export interface R extends Base { m: number }
`);
    expect(messageOf(() => parse(`<r><n>${INEXACT}</n><m>${INEXACT}</m></r>`))).toBe(
      `/r/n: ${INEXACT} cannot be read exactly as a number`,
    );
  });

  it.each([
    ["a string", "n: string;", ""],
    ["a boolean", "n: boolean;", ""],
    ["a bigint", "n: bigint;", ""],
    ["string literals", `n: "a" | "b";`, ""],
    ["an object", "n: T;", "export interface T { a: string }"],
    ["a union of elements", "n: (A | B)[];", KINDS],
  ])("is reported on %s", async (_label, property, more) => {
    expect((await generated(rootOf(`/** @xmlInteger */ ${property}`, more))).messages).toEqual([
      "@xmlInteger requires a number, an array of numbers, or numbers with string literals",
    ]);
  });

  it("is in the model, and absent from it without the tag", async () => {
    const project = await createTestProject({
      "model.ts": rootOf(`
        /** @xmlInteger */ a: number;
        b: number;
        /** @xmlInteger */ c: number | "all";
        /** @xmlInteger @xmlTokens */ d: number[];
        e: bigint;
        f: bigint | "all";
      `),
    });
    const model = project.withProgram(["model.ts"], (program) => extractModel(program)).model;
    const types = model.types[0]?.fields.map((field) => ("type" in field ? field.type : undefined));
    expect(types).toEqual([
      { kind: "number", integer: true },
      { kind: "number" },
      { kind: "enum", values: ["all"], allowNumber: true, integer: true },
      { kind: "tokens", item: { kind: "number", integer: true } },
      { kind: "bigint" },
      { kind: "enum", values: ["all"], allowNumber: false, allowBigint: true },
    ]);
  });
});

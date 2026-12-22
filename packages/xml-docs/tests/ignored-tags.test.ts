/** Tags that TypeScript does not give to a declaration, since their comment starts after other code on its line. */

import { describe, expect, it } from "vitest";

import { extractModel } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const ignored = (tag: string): string => `@${tag} is ignored: start its comment on a new line`;

/** The problems in a file, each with its line and column. */
async function problemsOf(source: string): Promise<readonly string[]> {
  const project = await createTestProject({ "model.ts": source });
  return project.withProgram(["model.ts"], (program) =>
    extractModel(program).diagnostics.map(
      ({ line, column, message }) => `${line}:${column} ${message}`,
    ),
  );
}

describe("a tag that starts after other code on its line", () => {
  it.each<readonly [label: string, source: string, expected: readonly string[]]>([
    [
      "after { in an interface",
      "/** @xmlRoot r */\nexport interface R { /** @xmlAttribute */ n: number }",
      [`2:22 ${ignored("xmlAttribute")}`],
    ],
    [
      "after { in a type alias",
      "/** @xmlRoot r */\nexport type R = { /** @xmlAttribute */ n: number };",
      [`2:19 ${ignored("xmlAttribute")}`],
    ],
    [
      "after { in a class",
      "/** @xmlRoot r */\nexport class R { /** @xmlAttribute */ n = 1; constructor(init: { n: number }) { this.n = init.n; } }",
      [`2:18 ${ignored("xmlAttribute")}`],
    ],
    [
      "after { with the property on the next line",
      "/** @xmlRoot r */\nexport interface R { /** @xmlAttribute */\n  n: number;\n}",
      [`2:22 ${ignored("xmlAttribute")}`],
    ],
    [
      "after another property and ;",
      "/** @xmlRoot r */\nexport interface R {\n  a: string; /** @xmlAttribute */ n: number;\n}",
      [`3:14 ${ignored("xmlAttribute")}`],
    ],
    [
      "after another property and ,",
      "/** @xmlRoot r */\nexport interface R {\n  a: string, /** @xmlAttribute */ n: number\n}",
      [`3:14 ${ignored("xmlAttribute")}`],
    ],
    [
      "behind its property",
      "/** @xmlRoot r */\nexport interface R {\n  n: number; /** @xmlAttribute */\n  a: string;\n}",
      [`3:14 ${ignored("xmlAttribute")}`],
    ],
    [
      "behind the last property",
      "/** @xmlRoot r */\nexport interface R {\n  n: number; /** @xmlAttribute */\n}",
      [`3:14 ${ignored("xmlAttribute")}`],
    ],
    [
      "after another comment",
      "/** @xmlRoot r */\nexport interface R { /* a\n b */ /** @xmlAttribute */ n: number }",
      [`3:7 ${ignored("xmlAttribute")}`],
    ],
    [
      "each of several",
      "/** @xmlRoot r */\nexport interface R { /** @xmlAttribute */ n: number; /** @xmlText */ t: string }",
      [`2:22 ${ignored("xmlAttribute")}`, `2:54 ${ignored("xmlText")}`],
    ],
    [
      "on a type",
      "type Z = string; /** @xmlRoot r */ export interface R { a?: Z }",
      [`1:18 ${ignored("xmlRoot")}`],
    ],
    [
      "on a type, beside another root",
      "/** @xmlRoot r */\nexport interface R { a?: string } /** @xmlRoot s */ export interface S { a?: string }",
      [`2:35 ${ignored("xmlRoot")}`],
    ],
    [
      "behind a type",
      "export interface R { a?: string } /** @xmlRoot r */",
      [`1:35 ${ignored("xmlRoot")}`],
    ],
    [
      "on the kinds of a union",
      '/** @xmlRoot r */\nexport interface R {\n  items: ({ /** @xmlKind a */ kind: "A"; v: string } | { /** @xmlKind b */ kind: "B" })[];\n}',
      [`3:13 ${ignored("xmlKind")}`, `3:58 ${ignored("xmlKind")}`],
    ],
    [
      "once, in a property that several types inherit",
      "interface B { /** @xmlAttribute */ n: number }\n/** @xmlRoot r */\nexport interface R extends B {}\n/** @xmlRoot s */\nexport interface S extends B {}",
      [`1:15 ${ignored("xmlAttribute")}`],
    ],
  ])("is an error: %s", async (_label, source, expected) => {
    expect(await problemsOf(source)).toEqual(expected);
  });

  it.each<readonly [label: string, source: string]>([
    ["at the start of the file", "/** @xmlRoot r */ export interface R { a?: string }"],
    [
      "on a new line, also after another comment on it",
      "/** @xmlRoot r */\nexport interface R {\n  /* a */ /** @xmlAttribute */ n: number; // b\n  /** @xmlText */ t: string;\n}",
    ],
    [
      "another tag, or none",
      "/** @xmlRoot r */\nexport interface R { /** @deprecated a */ n: number; /** b */ t: string }",
    ],
    [
      "a tag that is only named",
      "/** @xmlRoot r */\nexport interface R { /** Not an `@xmlAttribute`. */ n: number }",
    ],
    [
      "a parameter of a constructor, which TypeScript gives its comment",
      "/** @xmlRoot r */\nexport class R {\n  constructor(/** @xmlAttribute */ public n: number) {}\n}",
    ],
  ])("is not reported: %s", async (_label, source) => {
    expect(await problemsOf(source)).toEqual([]);
  });
});

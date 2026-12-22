/** Attribute values that look like the mark that the builder puts on the type's name in `xsi:type`. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject, type LoadedModule } from "./helpers.js";

/** `Plain` is a type in no namespace, whose elements need a prefix. */
const KEPT = `
/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
  /** @xmlAttribute */
  title?: string;
  /**
   * @xmlAttribute
   * @xmlNamespace urn:a a
   */
  own?: string;
  child?: R;
  shape?: Circle | Plain;
  /** @xmlAnyAttribute */
  other?: Record<string, string>;
}

/** @xmlNamespace urn:a a */
export interface Circle {
  /** @xmlType */
  xsiType: "Circle";
  /** @xmlAttribute */
  title?: string;
}

export interface Plain {
  /** @xmlType */
  xsiType: "Plain";
  /** @xmlAttribute */
  title?: string;
}
`;

/** Nothing here is kept or chosen by `xsi:type`. */
const SIMPLE = `
/**
 * @xmlRoot r
 * @xmlNamespace urn:a a
 */
export interface R {
  /** @xmlAttribute */
  title?: string;
  child?: R;
}
`;

const modules = new Map<string, LoadedModule>();

beforeAll(async () => {
  const project = await createTestProject({ "kept.ts": KEPT, "simple.ts": SIMPLE });
  for (const name of ["kept", "simple"]) {
    const result = project.withProgram([`${name}.ts`], (program) =>
      generateFromProgram(program, { outFile: project.file(`${name}.xml.ts`) }),
    );
    expect(result.diagnostics).toEqual([]);
    await project.write(`${name}.xml.ts`, result.code);
    modules.set(name, await project.load(`${name}.xml.ts`));
  }
  expect(project.typeErrors(["kept.xml.ts", "simple.xml.ts"])).toEqual([]);
}, 60_000);

type Prefixes = Readonly<Record<string, string>>;

const build = (file: string, value: unknown, prefixes: Prefixes | undefined): string =>
  String(
    modules.get(file)?.fn("buildR")(
      value,
      adapter,
      ...(prefixes === undefined ? [] : [{ prefixes }]),
    ),
  );

const PLACES: readonly (readonly [string, string, (text: string) => object])[] = [
  ["a declared attribute", "kept", (title) => ({ title })],
  ["a declared attribute with a namespace", "kept", (own) => ({ own })],
  ["a declared attribute of a child", "kept", (title) => ({ child: { title } })],
  ["a kept attribute", "kept", (k) => ({ other: { k } })],
  ["a kept attribute of a child", "kept", (k) => ({ child: { other: { k } } })],
  ["an attribute beside xsi:type", "kept", (title) => ({ shape: { xsiType: "Circle", title } })],
  [
    "an attribute beside an xsi:type in no namespace",
    "kept",
    (title) => ({ shape: { xsiType: "Plain", title } }),
  ],
  ["an attribute in a module that keeps nothing", "simple", (title) => ({ child: { title } })],
];

const OPTIONS: readonly (readonly [string, Prefixes | undefined])[] = [
  ["no option", undefined],
  ["the default namespace", { "urn:a": "" }],
  ["another prefix", { "urn:a": "z" }],
];

describe.each(PLACES)("a value that starts with {type}, in %s", (_place, file, valueOf) => {
  it.each(OPTIONS)("is written like any other value, with %s", (_option, prefixes) => {
    for (const text of ["{type}abc", "{type}a:abc", "{type}"]) {
      const ordinary = build(file, valueOf("ordinary"), prefixes);
      expect(ordinary).toContain(`="ordinary"`);
      expect(build(file, valueOf(text), prefixes)).toBe(
        ordinary.replace(`="ordinary"`, `="${text}"`),
      );
    }
  });
});

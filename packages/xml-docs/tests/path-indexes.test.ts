/** The index in the paths of errors and reports, for the elements of a repeated choice and of mixed content. */

import { XmlDataError, type XmlReadOptions } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

/** Elements that have a number, so that each of them can have a bad value. */
const NUMBERS: readonly string[] = ["n", ...Array.from({ length: 11 }, (_, index) => `n${index}`)];

const numberType = (name: string): string => `
/** @xmlNamespace urn:a a */
export interface Type_${name} {
  /** @xmlKind */
  kind: "${name}";
  /** @xmlText */
  value: number;
}`;

const UNION = ["A", "Other", "Plain", ...NUMBERS.map((name) => `Type_${name}`)].join(" | ");

/** `n` is in two namespaces, and `plain` in none, so that it is found by its tag. */
const MODEL = `
/**
 * @xmlRoot list
 * @xmlNamespace urn:a a
 */
export interface List {
  items?: (${UNION})[];
}
/**
 * @xmlRoot mixed
 * @xmlNamespace urn:a a
 */
export interface Mixed {
  content?: (string | ${UNION})[];
}
/** @xmlNamespace urn:a a */
export interface A {
  /** @xmlKind */
  kind: "a";
  /** @xmlText */
  value: string;
}
/** @xmlNamespace urn:b b */
export interface Other {
  /** @xmlKind n */
  kind: "b:n";
  /** @xmlText */
  value: number;
}
export interface Plain {
  /** @xmlKind */
  kind: "plain";
  /** @xmlText */
  value: number;
}
${NUMBERS.map(numberType).join("\n")}
`;

type Parse = (xml: string, options?: XmlReadOptions) => unknown;

const parsers: Record<string, Parse> = {};

beforeAll(async () => {
  const project = await createTestProject({ "model.ts": MODEL });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  parsers["list"] = (xml, options) => module.fn("parseList")(xml, adapter, options);
  parsers["mixed"] = (xml, options) => module.fn("parseMixed")(xml, adapter, options);
}, 60_000);

const localName = (name: string): string => name.slice(name.indexOf(":") + 1);

/** The path of each element: its name, and how many with that name are before it. */
const pathsOf = (root: string, names: readonly string[]): readonly string[] =>
  names.map((name, index) => {
    const before = names.slice(0, index).filter((other) => localName(other) === localName(name));
    return `/${root}/${localName(name)}[${before.length}]`;
  });

const repeat = (names: string, count: number): readonly string[] =>
  Array.from({ length: count }, () => names.split(" ")).flat();

describe.each(["list", "mixed"])("the index of an element in the array of <%s>", (root) => {
  const between = root === "mixed" ? "text" : "";
  const documentOf = (elements: readonly (readonly [name: string, value: string])[]): string =>
    `<${root} xmlns="urn:a" xmlns:b="urn:b" xmlns:old="urn:old">` +
    elements.map(([name, value]) => `${between}<${name}>${value}</${name}>`).join("") +
    `</${root}>`;
  const parse: Parse = (xml, options) => parsers[root]?.(xml, options);

  /** The path of the error that a document is rejected with. */
  const rejected = (xml: string, options?: XmlReadOptions): string => {
    try {
      parse(xml, options);
    } catch (error) {
      if (error instanceof XmlDataError) {
        return error.path;
      }
      throw error;
    }
    return "none";
  };

  /** The paths of the reports for a document. */
  const reported = (xml: string, options?: XmlReadOptions): readonly string[] => {
    const paths: string[] = [];
    parse(xml, { ...options, errors: "report", onReport: ({ path }) => paths.push(path) });
    return paths;
  };

  it("counts the elements with the same name", () => {
    const xml = documentOf([
      ["a", "x"],
      ["a", "y"],
      ["n", "oops"],
    ]);
    expect(() => parse(xml)).toThrow(`/${root}/n[0]: expected a number, got "oops"`);
    expect(reported(xml)).toEqual([`/${root}/n[0]`]);
  });

  it.each<readonly [label: string, names: readonly string[]]>([
    ["one element", ["n"]],
    ["one name", repeat("n", 20)],
    ["two names in turn", repeat("n n0", 10)],
    ["runs of a name", [...repeat("n", 5), ...repeat("n0", 7), ...repeat("n", 5)]],
    ["three names, eight elements", repeat("n n0 n1", 3).slice(0, 8)],
    ["three names, nine elements", repeat("n n0 n1", 3)],
    ["many names", [...NUMBERS, ...NUMBERS.toReversed(), ...NUMBERS]],
    ["a name that comes late", [...repeat("n", 12), ...repeat("n0 n", 3)]],
    ["one name in two namespaces", ["n", "b:n", "b:n", "n"]],
    ["one name in two namespaces, many elements", repeat("n b:n n0", 8)],
    ["the other namespace late", [...repeat("n", 9), ...repeat("b:n n", 3)]],
    ["both namespaces late", [...repeat("n0", 9), ...repeat("b:n n", 3)]],
    ["an element that is found by its tag", repeat("plain n", 6)],
  ])("is right for %s", (_label, names) => {
    const paths = pathsOf(root, names);
    // An element that is left out still counts, since all of them are here.
    expect(reported(documentOf(names.map((name) => [name, "oops"])))).toEqual(paths);
    expect(
      names.map((_name, bad) =>
        rejected(documentOf(names.map((name, index) => [name, index === bad ? "oops" : "1"]))),
      ),
    ).toEqual(paths);
  });

  it("does not count elements that are unknown", () => {
    for (const count of [1, 10]) {
      const names = repeat("n n0", count);
      const xml = documentOf(names.flatMap((name) => [["unknown", "1"] as const, [name, "oops"]]));
      expect(reported(xml).filter((path) => !path.includes("unknown"))).toEqual(
        pathsOf(root, names),
      );
    }
  });

  it("counts the elements of namespaces that are aliases together", () => {
    const options: XmlReadOptions = { namespaceAliases: { "urn:old": "urn:a" } };
    for (const count of [1, 10]) {
      const names = repeat("n old:n", count);
      const elements = names.map((name) => [name, "oops"] as const);
      expect(reported(documentOf(elements), options)).toEqual(pathsOf(root, names));
      expect(
        rejected(
          documentOf([
            ["n", "1"],
            ["old:n", "oops"],
          ]),
          options,
        ),
      ).toBe(`/${root}/n[1]`);
    }
  });
});

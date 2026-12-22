/** Elements without attributes, in modules whose builders settle prefixes and declarations. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject, type LoadedModule, type TestProject } from "./helpers.js";
import { meaning } from "./meaning.js";

const MODEL = `
/**
 * @xmlRoot library
 * @xmlNamespace urn:lib lib
 */
export interface Library {
  /** @xmlAnyAttribute */
  readonly other?: Readonly<Record<string, string>>;
  readonly book?: readonly Book[];
}

/** @xmlNamespace urn:lib lib */
export interface Book {
  /** @xmlAnyAttribute */
  readonly other?: Readonly<Record<string, string>>;
  readonly title?: string;
  readonly author?: Author;
  /** @xmlNamespace */
  readonly note?: Note;
}

/** @xmlNamespace urn:lib lib */
export interface Author {
  readonly name?: string;
}

export interface Note {
  readonly text?: string;
  /** @xmlNamespace urn:lib lib */
  readonly title?: string;
}
`;

const DEFAULT = { "urn:lib": "" };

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

const build = (value: unknown, prefixes?: Readonly<Record<string, string>>): string =>
  String(
    generated.fn("buildLibrary")(value, adapter, ...(prefixes === undefined ? [] : [{ prefixes }])),
  );

/** How many objects are made from entries while a library with this many books is built. */
function objectsMade(books: number, prefixes?: Readonly<Record<string, string>>): number {
  const value = {
    book: Array.from({ length: books }, () => ({ title: "t", author: { name: "n" } })),
  };
  const fromEntries = vi.spyOn(Object, "fromEntries");
  try {
    build(value, prefixes);
    return fromEntries.mock.calls.length;
  } finally {
    fromEntries.mockRestore();
  }
}

describe("elements without attributes", () => {
  it("generate code that type-checks under strict compiler options", () => {
    expect(project.typeErrors(["model.ts", "out.xml.ts"])).toEqual([]);
  });

  // They have no declarations or marks to settle, so collecting those for each
  // of them only takes time.
  it.each([
    ["without the option", undefined],
    ["as the default namespace", DEFAULT],
    ["with another prefix", { "urn:lib": "l" }],
  ])("are not searched for declarations: %s", (_label, prefixes) => {
    expect(objectsMade(50, prefixes)).toBe(objectsMade(1, prefixes));
  });

  it("keep their namespace below one that gives their prefix to another", () => {
    const value = {
      book: [{ other: { "xmlns:lib": "urn:o", "lib:k": "1" }, author: { name: "n" } }],
    };
    expect(meaning(build(value))).toEqual(
      meaning(
        `<x:library xmlns:x="urn:lib"><x:book xmlns:o="urn:o" o:k="1"><x:author><x:name>n</x:name></x:author></x:book></x:library>`,
      ),
    );
  });

  it("go in and out of no namespace", () => {
    const value = { book: [{ note: { text: "x", title: "t" }, author: { name: "n" } }] };
    const expected = meaning(
      `<library xmlns="urn:lib"><book><author><name>n</name></author><note xmlns=""><text>x</text><title xmlns="urn:lib">t</title></note></book></library>`,
    );
    for (const prefixes of [undefined, DEFAULT, { "urn:lib": "l" }]) {
      expect(meaning(build(value, prefixes))).toEqual(expected);
    }
    expect(build(value, DEFAULT)).toContain(
      `<note xmlns=""><text>x</text><title xmlns="urn:lib">t</title></note>`,
    );
  });
});

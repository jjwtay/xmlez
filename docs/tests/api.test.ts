import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, expectTypeOf, it } from "vitest";

import {
  API_PACKAGES,
  type ApiExport,
  type ApiPackage,
  extractApi,
  renderApiPage,
  undocumented,
} from "../scripts/api.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REPOSITORY = "https://github.com/jjwtay/xmlez";

const SAMPLE = {
  name: "@example/sample",
  slug: "sample",
  dir: "docs/tests/fixtures/sample",
} as const;

let sample: ApiPackage;
let page: string;

function exported(name: string): ApiExport {
  const found = sample.exports.find((entry) => entry.name === name);
  if (found === undefined) {
    throw new Error(`${name} is not exported`);
  }
  return found;
}

beforeAll(() => {
  const [extracted] = extractApi([SAMPLE], { root: ROOT });
  if (extracted === undefined) {
    throw new Error("no package extracted");
  }
  sample = extracted;
  page = renderApiPage(sample, [sample], { repository: REPOSITORY });
}, 60_000);

describe("extractApi", () => {
  it("reads the package's name and description from package.json", () => {
    expect(sample).toMatchObject({
      name: "@example/sample",
      slug: "sample",
      description: "A sample package for the API reference tests.",
    });
  });

  it("lists what the entry point exports, in order, through re-exports", () => {
    expect(sample.exports.map((entry) => [entry.name, entry.kind])).toEqual([
      ["add", "function"],
      ["greet", "function"],
      ["DEFAULT_GREETING", "variable"],
      ["SampleError", "class"],
      ["Options", "interface"],
      ["Shape", "type"],
      ["Tagged", "interface"],
      ["Undocumented", "interface"],
    ]);
  });

  it("gives function signatures without bodies", () => {
    expect(exported("add").signature).toBe("function add(a: number, b: number): number");
    expect(exported("greet").signature).toBe(
      "function greet(name: string, options: Options = {}): string",
    );
  });

  it("gives a variable's declared or inferred type", () => {
    expect(exported("DEFAULT_GREETING").signature).toBe('const DEFAULT_GREETING: "Hello"');
  });

  it("gives types without their doc comments", () => {
    expect(exported("Shape").signature).toBe(
      [
        "type Shape =",
        '  | { readonly kind: "circle"; readonly radius: number }',
        '  | { readonly kind: "square"; readonly side: number };',
      ].join("\n"),
    );
    expect(exported("Options").signature).toBe(
      [
        "interface Options {",
        "  readonly greeting?: string;",
        "  readonly loud?: boolean;",
        "}",
      ].join("\n"),
    );
    expect(exported("SampleError").signature).toBe("class SampleError extends Error");
  });

  it("keeps doc comments as written, tags apart", () => {
    expect(exported("add").doc).toEqual({
      summary: "Adds two numbers.",
      tags: [
        { name: "param", text: "a - The first number." },
        { name: "param", text: "b - The second number." },
        { name: "returns", text: "Their sum." },
        { name: "example", text: "```ts\nadd(1, 2); // 3\n```" },
      ],
    });
    expect(exported("greet").doc.summary).toBe(
      "Greets someone, with {@link DEFAULT_GREETING} unless `options` say otherwise.",
    );
  });

  it("lists members with their own docs", () => {
    expect(exported("Options").members).toEqual([
      {
        name: "greeting",
        signature: "readonly greeting?: string",
        doc: {
          summary: "The word to greet with.",
          tags: [{ name: "defaultValue", text: '`"Hello"`' }],
        },
      },
      { name: "loud", signature: "readonly loud?: boolean", doc: { summary: "", tags: [] } },
    ]);
    expect(exported("SampleError").members.map((member) => member.signature)).toEqual([
      "readonly who: string",
      "constructor(who: string)",
    ]);
  });

  it("splits tags that start mid-line, as TypeScript does, but not inside code", () => {
    expect(exported("Tagged").members.map((member) => member.doc)).toEqual([
      { summary: "Only in version 2.", tags: [{ name: "deprecated", text: "" }] },
      { summary: "Written as `@_name`, or mail user@example.com.", tags: [] },
    ]);
  });

  it("records where each export is declared", () => {
    expect(exported("add").source).toEqual({
      file: "docs/tests/fixtures/sample/src/internal/functions.ts",
      line: 17,
    });
  });
});

describe("undocumented", () => {
  it("names exports without a doc comment", () => {
    expect(undocumented(sample)).toEqual(["Undocumented"]);
  });

  it("finds none in the xmlez packages", () => {
    const missing = extractApi(API_PACKAGES, { root: ROOT }).flatMap((entry) =>
      undocumented(entry).map((name) => `${entry.name}: ${name}`),
    );
    expect(missing).toEqual([]);
  }, 60_000);
});

describe("renderApiPage", () => {
  it("starts with the package and its description", () => {
    expect(
      page.startsWith("# @example/sample\n\nA sample package for the API reference tests.\n"),
    ).toBe(true);
  });

  it("groups exports by kind under headings VitePress slugs as links do", () => {
    const headings = page.split("\n").filter((line) => line.startsWith("#"));
    expect(headings).toEqual([
      "# @example/sample",
      "## Functions",
      "### add",
      "### greet",
      "## Classes",
      "### SampleError",
      "## Constants",
      "### DEFAULT_GREETING",
      "## Interfaces",
      "### Options",
      "### Tagged",
      "### Undocumented",
      "## Types",
      "### Shape",
    ]);
  });

  it("shows signatures, parameters, returns and examples", () => {
    expect(page).toContain("```ts\nfunction add(a: number, b: number): number\n```");
    expect(page).toContain("| `a` | The first number. |");
    expect(page).toContain("**Returns:** Their sum.");
    expect(page).toContain("```ts\nadd(1, 2); // 3\n```");
  });

  it("turns {@link} into links to the export", () => {
    expect(page).toContain(
      "Greets someone, with [`DEFAULT_GREETING`](#DEFAULT_GREETING) unless `options` say otherwise.",
    );
    expect(page).toContain("**See also:** [`add`](#add)");
    expect(page).toContain("The greeting used when [`Options.greeting`](#Options) is not given.");
  });

  it("links to exports of other packages, and leaves unknown names as code", () => {
    const other: ApiPackage = { ...sample, name: "@example/other", slug: "other", exports: [] };
    const linked = renderApiPage(
      {
        ...other,
        exports: [
          {
            ...exported("add"),
            doc: { summary: "Calls {@link add} and {@link Missing}.", tags: [] },
          },
        ],
      },
      [sample, other],
      { repository: REPOSITORY },
    );
    expect(linked).toContain("Calls [`add`](/api/sample#add) and `Missing`.");
  });

  it("marks deprecations, defaults and sources", () => {
    expect(page).toContain("::: warning Deprecated\nUse a template literal.\n:::");
    expect(page).toContain(
      '- `readonly greeting?: string`: The word to greet with. Default: `"Hello"`.',
    );
    expect(page).toContain("- `readonly loud?: boolean`");
    expect(page).toContain(
      `[Source](${REPOSITORY}/blob/main/docs/tests/fixtures/sample/src/internal/functions.ts#L17)`,
    );
  });
});

describe("API_PACKAGES", () => {
  it("covers every published package", () => {
    expect(API_PACKAGES.map((entry) => entry.name)).toEqual([
      "@xmlez/xml-docs",
      "@xmlez/xsd",
      "@xmlez/xsd-codegen",
      "@xmlez/dtd",
      "@xmlez/adapter",
      "@xmlez/adapter-fast-xml-parser",
      "@xmlez/adapter-domparser",
      "@xmlez/adapter-sax",
    ]);
    expectTypeOf(API_PACKAGES).toEqualTypeOf<
      readonly {
        readonly name: string;
        readonly slug: string;
        readonly dir: string;
        readonly categories?: Readonly<Record<string, string>>;
      }[]
    >();
  });
});

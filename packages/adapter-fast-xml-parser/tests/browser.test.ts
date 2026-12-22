import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { rolldown } from "rolldown";
import { describe, expect, it } from "vitest";

/** The last `detailed-xml-validator` that loads in browsers, which the README tells apps to use. */
const OVERRIDE = {
  "detailed-xml-validator": fileURLToPath(import.meta.resolve("detailed-xml-validator-2.1.0")),
};

/**
 * `code` as one script for browsers, with the packages it imports. Unused code
 * is kept, as development servers do: some bundlers remove what crashes.
 */
async function bundle(code: string, alias: Record<string, string> = {}): Promise<string> {
  const entry = "\0entry.js";
  const build = await rolldown({
    input: entry,
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    platform: "browser",
    treeshake: false,
    resolve: { alias, conditionNames: ["@xmlez/source", "browser", "import", "default"] },
    plugins: [
      {
        name: "entry",
        resolveId: (id) => (id === entry ? id : null),
        load: (id) => (id === entry ? code : null),
      },
    ],
  });
  try {
    const { output } = await build.generate({ format: "iife" });
    return output[0].code;
  } finally {
    await build.close();
  }
}

/**
 * Runs a bundle that sets `globalThis.result`. The context has what every
 * browser has and the packages use, and no `Buffer`, `process` or `require`.
 */
function run(script: string): unknown {
  const context: { result?: unknown } = {};
  runInNewContext(script, Object.assign(context, { TextDecoder }));
  return context.result;
}

const PARSE = `
  import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
  globalThis.result = JSON.stringify(fastXmlParserAdapter.parse("<a>1</a>"));
`;

describe("in a browser", () => {
  it("loads and parses with the override of the README", async () => {
    expect(run(await bundle(PARSE, OVERRIDE))).toBe('[{"a":[{"#text":"1"}]}]');
  });

  // When this fails after an update, the crash may be fixed upstream: see
  // https://github.com/jjwtay/xmlez/issues/31 for what to change then.
  it("does not load without the override", async () => {
    const script = await bundle(PARSE);
    expect(() => run(script)).toThrow(/^Buffer is not defined$/);
  });

  it("loads @xmlez/adapter", async () => {
    const script = await bundle(`
      import { createElement } from "@xmlez/adapter";
      globalThis.result = JSON.stringify(createElement("a", {}, []));
    `);
    expect(run(script)).toBe('{"a":[]}');
  });

  it("loads @xmlez/adapter-domparser", async () => {
    const script = await bundle(`
      import { domParserAdapter } from "@xmlez/adapter-domparser";
      globalThis.result = domParserAdapter.serialize([{ a: [] }]);
    `);
    expect(run(script)).toBe("<a/>");
  });
});

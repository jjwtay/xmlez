/** The conformance cases in a bundle for browsers, without what only Node.js has. */

import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { rolldown } from "rolldown";
import { expect, it } from "vitest";

import { conformanceCases } from "@xmlez/adapter";

const ENTRY = "\0entry.js";
const CODE = `
  import { XmlParseError, conformanceCases } from "@xmlez/adapter";
  import { saxAdapter } from "@xmlez/adapter-sax";
  globalThis.result = JSON.stringify(conformanceCases.map((testCase) => {
    if (testCase.kind === "parse") return [saxAdapter.parse(testCase.xml), testCase.expected];
    if (testCase.kind === "roundtrip") {
      return [saxAdapter.parse(saxAdapter.serialize(testCase.document)), testCase.document];
    }
    try {
      return [saxAdapter.parse(testCase.xml), "an error"];
    } catch (error) {
      return [error instanceof XmlParseError, true];
    }
  }));
`;

/** One script for browsers. Unused code is kept, as development servers do. */
async function bundle(): Promise<string> {
  const build = await rolldown({
    input: ENTRY,
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    platform: "browser",
    treeshake: false,
    resolve: { conditionNames: ["@xmlez/source", "browser", "import", "default"] },
    plugins: [
      {
        name: "entry",
        resolveId: (id) => (id === ENTRY ? id : null),
        load: (id) => (id === ENTRY ? CODE : null),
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

it("passes the conformance cases in a browser without an override", async () => {
  const context: { result?: string } = {};
  // Every browser has these two. There is no Buffer, process or require.
  runInNewContext(await bundle(), Object.assign(context, { TextDecoder, WritableStream }));
  const results: unknown = JSON.parse(context.result ?? "[]");
  if (!Array.isArray(results)) throw new Error("No results");
  expect(results).toHaveLength(conformanceCases.length);
  for (const [actual, expected] of results) expect(actual).toEqual(expected);
});

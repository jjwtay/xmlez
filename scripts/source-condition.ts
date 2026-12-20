/**
 * Run from a package directory by its `prepack` and `postpack` scripts.
 *
 * Each package's `exports` has an `@xmlez/source` condition pointing at
 * `./src/index.ts`, so that tests and type-checking in this repository never
 * depend on a prior build. Published packages contain only `dist`, so `strip`
 * removes the condition from `package.json` before it is packed, and `restore`
 * puts it back afterwards.
 */
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";

const CONDITION = "@xmlez/source";
const SOURCE = "./src/index.ts";
const MANIFEST = "package.json";

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `manifest` with the condition removed from, or put first in, its `"."` export. */
export function withSourceCondition(manifest: Json, mode: "strip" | "restore"): Json {
  const exports = manifest["exports"];
  const entry = isRecord(exports) ? exports["."] : undefined;
  if (!isRecord(exports) || !isRecord(entry)) {
    throw new Error(`${MANIFEST} has no "." export with conditions`);
  }
  const { [CONDITION]: _removed, ...conditions } = entry;
  return {
    ...manifest,
    exports: {
      ...exports,
      ".": mode === "strip" ? conditions : { [CONDITION]: SOURCE, ...conditions },
    },
  };
}

async function main(mode: string | undefined): Promise<void> {
  if (mode !== "strip" && mode !== "restore") {
    throw new Error("Usage: source-condition.ts strip|restore");
  }
  const manifest: unknown = JSON.parse(await readFile(MANIFEST, "utf8"));
  if (!isRecord(manifest)) {
    throw new Error(`${MANIFEST} is not an object`);
  }
  await writeFile(MANIFEST, `${JSON.stringify(withSourceCondition(manifest, mode), null, 2)}\n`);
}

if (process.argv[1] === import.meta.filename) {
  await main(process.argv[2]);
}

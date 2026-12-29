/**
 * Runs one library: `node run.mjs <library> cases|size|speed`, and writes `results/<library>.<part>.json`.
 *
 * `cases` generates the code that the other two use.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import { build } from "esbuild";

import { casesOf, largeDocument, MEASURED } from "./cases.mjs";
import { changeOf, hasClass, missingFrom } from "./judge.mjs";
import { takeWarnings, tools } from "./tools.mjs";

const [name, part] = process.argv.slice(2);
const tool = tools[name];

const messageOf = (error) =>
  String(error?.message ?? error)
    .replace(/\s+/g, " ")
    .slice(0, 200);
const directoryOf = (entry) => path.resolve("generated", name, entry.name.replace(/[^\w.]+/g, "-"));

/** Bundles a module that reads, and that writes too unless it is read only. */
async function bundle(entry, options, settings) {
  const directory = directoryOf(entry);
  const { outputFiles } = await build({
    stdin: {
      contents: tool.entry(directory, entry.root, options),
      resolveDir: directory,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    logLevel: "silent",
    ...settings,
  });
  return outputFiles[0].contents;
}

/** The library as Node.js runs it: only what was generated is compiled. */
async function load(entry) {
  const code = await bundle(entry, {}, { platform: "node", packages: "external" });
  const file = path.join(directoryOf(entry), "run.mjs");
  writeFileSync(file, code);
  return import(pathToFileURL(file).href);
}

/** What is wrong with the document that is written for a value, if anything. */
function changeIn(library, xml, value) {
  try {
    const change = changeOf(xml, library.write(value));
    return change === undefined ? "ok" : `changed ${change}`.slice(0, 300);
  } catch (error) {
    return `error: ${messageOf(error)}`;
  }
}

/** The same for a copy of a value that is kept, where a copy can be made. */
function judgeCopy(library, xml, value) {
  if (hasClass(value)) {
    return "not judged";
  }
  try {
    return changeIn(library, xml, structuredClone(value));
  } catch (error) {
    return `error: ${messageOf(error)}`;
  }
}

/** What is wrong with what was read and written, if anything. */
function judge(library, xml) {
  let value;
  try {
    value = library.read(xml);
  } catch (error) {
    const read = `error: ${messageOf(error)}`;
    const kept = library.write === undefined ? "cannot write" : read;
    return { read, kept, copied: "not judged" };
  }
  const missing = missingFrom(xml, value);
  const read = missing === undefined ? "ok" : `lost ${JSON.stringify(missing)}`;
  if (library.write === undefined) {
    return { read, kept: "cannot write", copied: "not judged" };
  }
  const kept = changeIn(library, xml, value);
  return { read, kept, copied: kept === "ok" ? judgeCopy(library, xml, value) : "not judged" };
}

/** Whether the library throws or reports something for a document that is not valid. */
function isNoticed(library, xml) {
  let isReported = false;
  try {
    library.read(xml, () => {
      isReported = true;
    });
    return isReported;
  } catch {
    return true;
  }
}

/** The first problem of several documents. */
const worst = (verdicts) => verdicts.find((verdict) => verdict !== "ok") ?? "ok";

/** What a copy loses in a case that is kept, so that no loss is counted twice. */
function copiedOf(kept, verdicts) {
  if (kept !== "ok") {
    return "not judged";
  }
  // A loss in one document counts, also when another one is not judged.
  return worst(verdicts.toSorted((a, b) => (a === "not judged") - (b === "not judged")));
}

async function runCase(entry) {
  const directory = directoryOf(entry);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "schema.xsd"), entry.schema);
  let files;
  takeWarnings();
  let library;
  try {
    files = await tool.generate(directory, entry);
    library = await load(entry);
  } catch (error) {
    const verdict = `not generated: ${messageOf(error)}`;
    const copied = "not judged";
    return {
      read: verdict,
      kept: verdict,
      copied,
      noticed: {},
      files: [],
      warnings: takeWarnings(),
    };
  }
  const verdicts = entry.valid.map((xml) => judge(library, xml));
  const read = worst(verdicts.map((verdict) => verdict.read));
  // To reject every document is not to notice what is wrong with one.
  const canRead = !read.startsWith("error");
  const noticed = Object.fromEntries(
    Object.entries(entry.invalid).map(([what, xml]) => [what, canRead && isNoticed(library, xml)]),
  );
  const kept = worst(verdicts.map((verdict) => verdict.kept));
  return {
    read,
    kept,
    copied: copiedOf(
      kept,
      verdicts.map((verdict) => verdict.copied),
    ),
    noticed,
    files,
    warnings: takeWarnings(),
  };
}

async function runCases() {
  const results = {};
  for (const entry of casesOf()) {
    results[entry.name] = await runCase(entry);
  }
  return results;
}

async function measureSize(entry) {
  const settings = { platform: "browser", minify: true };
  const measure = async (options) => {
    const code = await bundle(entry, { isBrowser: true, ...options }, settings);
    return { bytes: code.length, gzip: gzipSync(code).length };
  };
  try {
    const read = await measure({ isReadOnly: true });
    const canWrite = (await load(entry)).write !== undefined;
    return { read, both: canWrite ? await measure({}) : undefined };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

/** The median of the times after some rounds to warm up. */
function medianOf(action) {
  const times = [];
  const end = performance.now() + 5000;
  while (times.length < 25 && (times.length < 5 || performance.now() < end)) {
    const start = performance.now();
    action();
    times.push(performance.now() - start);
  }
  const counted = times.slice(Math.floor(times.length / 3)).toSorted((a, b) => a - b);
  return Math.round(counted[Math.floor(counted.length / 2)]);
}

async function measureSpeed(entry) {
  try {
    const { read, write } = await load(entry);
    const xml = largeDocument();
    const value = read(xml);
    const missing = missingFrom(xml, value);
    return {
      megabytes: Number((xml.length / 1e6).toFixed(1)),
      isComplete: missing === undefined,
      readMs: medianOf(() => read(xml)),
      writeMs: write === undefined ? undefined : medianOf(() => write(value)),
    };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

const measured = casesOf().find((entry) => entry.name === MEASURED);
const parts = {
  cases: runCases,
  size: () => measureSize(measured),
  speed: () => measureSpeed(measured),
};
if (tool === undefined || parts[part] === undefined) {
  throw new Error("Usage: run.mjs <library> cases|size|speed");
}
const result = await parts[part]();
// Some of the libraries write to the console, so the result goes to a file.
mkdirSync("results", { recursive: true });
writeFileSync(path.join("results", `${name}.${part}.json`), `${JSON.stringify(result, null, 2)}\n`);

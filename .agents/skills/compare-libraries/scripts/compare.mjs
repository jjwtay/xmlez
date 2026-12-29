/**
 * Runs the whole comparison: `node compare.mjs <empty directory> [--local]`.
 *
 * It installs the newest versions of the other libraries in the directory, with our
 * published packages, or with those of this working tree for `--local`. Everything it
 * writes goes in there, and the numbers to `results/`.
 */
import { execFile, execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
// The skill can be reached through a link in `.claude/skills/`.
const SKILL = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const REPOSITORY = path.resolve(SKILL, "../../..");
const OURS = ["adapter", "adapter-domparser", "adapter-fast-xml-parser", "adapter-sax"].concat(
  "xml-docs",
  "xsd",
  "xsd-codegen",
);

const args = process.argv.slice(2);
const isLocal = args.includes("--local");
const directory = args.find((argument) => !argument.startsWith("--"));
if (directory === undefined) {
  throw new Error("say in which empty directory to work");
}
const work = path.resolve(directory);
mkdirSync(work, { recursive: true });
if (readdirSync(work).length > 0) {
  throw new Error(`${work} is not empty`);
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const npm = (options, cwd = work) =>
  execFileSync("npm", ["--loglevel=error", ...options], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

/** What to install for our packages. */
function ourPackages() {
  if (!isLocal) {
    return OURS.map((name) => `@xmlez/${name}@latest`);
  }
  const packed = path.join(work, "packed");
  mkdirSync(packed);
  npm(["run", "build"], REPOSITORY);
  const workspaces = OURS.flatMap((name) => ["-w", `packages/${name}`]);
  npm(["pack", ...workspaces, "--pack-destination", packed], REPOSITORY);
  return readdirSync(packed).map((file) => path.join(packed, file));
}

/** Installs everything, and gives the versions. */
function install() {
  writeFileSync(path.join(work, "package.json"), '{ "private": true, "type": "module" }');
  const { compared } = readJson(path.join(SKILL, "libraries.json"));
  const names = [...Object.keys(compared), "@cerios/xml-poto"];
  const others = [...names, "zod"].map((name) => `${name}@latest`);
  const helpers = ["esbuild", "saxes", "typescript@latest", "@types/node"];
  // The code of others: nothing of it may run while it is installed.
  npm(
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--legacy-peer-deps"].concat(
      others,
      helpers,
      ourPackages(),
    ),
  );
  return Object.fromEntries(
    ["@xmlez/xml-docs", ...names].map((name) => [
      name,
      readJson(path.join(work, "node_modules", name, "package.json")).version,
    ]),
  );
}

const env = {
  ...process.env,
  XMLEZ_FIXTURES: path.join(REPOSITORY, "packages/xsd-codegen/tests/fixtures"),
};
const failed = [];

/** Runs a part for one library in a process of its own, and gives the numbers. */
async function measure(name, part) {
  try {
    await run(process.execPath, ["run.mjs", name, part], { cwd: work, env, timeout: 100_000 });
    return readJson(path.join(work, "results", `${name}.${part}.json`));
  } catch (error) {
    failed.push(`${name} ${part}: ${(error.stderr || error.message).trim().slice(-400)}`);
    return undefined;
  }
}

/** The cases whose generated types do not compile, by library. */
async function checkTypes(cases) {
  const names = Object.keys(cases);
  const results = await Promise.all(
    names.map(async (name) => {
      const files = Object.entries(cases[name] ?? {}).flatMap(([title, entry]) =>
        entry.files.map((file) =>
          path.join("generated", name, title.replace(/[^\w.]+/g, "-"), file),
        ),
      );
      if (files.length === 0) {
        return [];
      }
      const options =
        "--noEmit --strict --skipLibCheck --target es2022 --module nodenext --allowImportingTsExtensions";
      const compiler = "node_modules/typescript/bin/tsc";
      try {
        await run(process.execPath, [compiler, ...options.split(" "), ...files], {
          cwd: work,
          maxBuffer: 2 ** 26,
        });
        return [];
      } catch (error) {
        const lines = error.stdout.split("\n").filter((line) => line.includes("error TS"));
        writeFileSync(path.join(work, "results", `${name}.types.txt`), error.stdout);
        return [...new Set(lines.map((line) => line.split(/[\\/]/)[2]))];
      }
    }),
  );
  return Object.fromEntries(names.map((name, index) => [name, results[index]]));
}

const versions = install();
for (const file of readdirSync(path.join(SKILL, "scripts"))) {
  copyFileSync(path.join(SKILL, "scripts", file), path.join(work, file));
}
// Only now, since it needs what was installed.
const { tools } = await import(path.join(work, "tools.mjs"));
const names = Object.keys(tools);

const all = async (part) =>
  Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await measure(name, part)])),
  );
const cases = await all("cases");
const [types, size] = await Promise.all([checkTypes(cases), all("size")]);
// One after the other, and after everything else, so that they do not disturb each other.
const speed = {};
for (const name of names) {
  speed[name] = await measure(name, "speed");
}

const summary = {
  date: new Date().toISOString().slice(0, 10),
  node: process.version,
  ours: isLocal ? "working tree" : "published",
  versions,
  cases,
  types,
  size,
  speed,
};
writeFileSync(path.join(work, "results/summary.json"), `${JSON.stringify(summary, null, 2)}\n`);

/** The verdicts of a library as one list, to count them and to compare them with the last time. */
function verdictsOf({ cases: results, types: broken }, name) {
  return Object.entries(results[name] ?? {}).flatMap(([title, result]) => [
    { kind: "read", title: `${title}: read`, verdict: result.read },
    { kind: "kept", title: `${title}: kept`, verdict: result.kept },
    // Runs before 2026-12-29 do not have it.
    { kind: "copied", title: `${title}: copied`, verdict: result.copied ?? "not judged" },
    ...Object.entries(result.noticed).map(([what, isNoticed]) => ({
      kind: "noticed",
      title: `${what}: noticed`,
      verdict: isNoticed ? "ok" : "not noticed",
    })),
    ...(result.files.length === 0
      ? []
      : [
          {
            kind: "types",
            title: `${title}: types`,
            verdict: broken[name].includes(title.replace(/[^\w.]+/g, "-"))
              ? "do not compile"
              : "ok",
          },
        ]),
  ]);
}

/** Neither right nor wrong. */
const isOpen = (verdict) => verdict === "cannot write" || verdict === "not judged";

/** Whether to list a verdict as changed. What was or is not judged is no news, but a loss is. */
function isChange(kind, was, is) {
  if (kind !== "copied") {
    return was !== is;
  }
  const before = was === undefined || isOpen(was) ? "ok" : was;
  return !isOpen(is) && is !== before;
}

const kilobytes = (bytes) => (bytes === undefined ? "-" : (bytes / 1000).toFixed(1));
console.log("Versions:", JSON.stringify(versions));
console.log("\nRight, of all cases:");
for (const name of names) {
  const verdicts = verdictsOf(summary, name);
  const scores = ["read", "kept", "copied", "noticed", "types"].map((kind) => {
    const entries = verdicts.filter((entry) => entry.kind === kind && !isOpen(entry.verdict));
    const right = entries.filter(({ verdict }) => verdict === "ok").length;
    return `${kind} ${entries.length === 0 ? "-" : `${right}/${entries.length}`}`.padEnd(15);
  });
  console.log(" ", name.padEnd(16), scores.join(" "));
}
console.log("\nWhat is not right:");
for (const name of names) {
  console.log(`  ${name}`);
  for (const { title, verdict } of verdictsOf(summary, name)) {
    if (verdict !== "ok" && !isOpen(verdict)) {
      console.log(`    ${title}: ${verdict}`);
    }
  }
  for (const [title, { warnings }] of Object.entries(cases[name] ?? {})) {
    if (warnings.length > 0) {
      console.log(`    ${title}: WARNED when generating: ${warnings[0].trim().slice(0, 200)}`);
    }
  }
}
console.log("\nGPX in the browser, minified and with gzip in kB, read | read and write:");
for (const name of names) {
  const { read, both, error } = size[name] ?? { error: "failed" };
  const pair = (part) => `${kilobytes(part?.bytes)} (${kilobytes(part?.gzip)})`;
  console.log(" ", name.padEnd(16), error ?? `${pair(read)} | ${pair(both)}`);
}
console.log("\nSpeed with a GPX track, median, read | write:");
for (const name of names) {
  const { readMs, writeMs, megabytes, isComplete, error } = speed[name] ?? { error: "failed" };
  const text = `${readMs} ms | ${writeMs ?? "-"} ms, for ${megabytes} MB`;
  console.log(" ", name.padEnd(16), error ?? `${text}${isComplete ? "" : ", VALUES MISSING"}`);
}

const previous = path.join(SKILL, "previous.json");
if (existsSync(previous)) {
  const before = readJson(previous);
  const changes = Object.entries(versions)
    .filter(([name, version]) => before.versions[name] !== version)
    .map(([name, version]) => `${name}: ${before.versions[name] ?? "not compared"} -> ${version}`);
  for (const name of names) {
    if (before.cases[name] === undefined) {
      changes.push(`${name}: not measured before`);
      continue;
    }
    const old = new Map(verdictsOf(before, name).map(({ title, verdict }) => [title, verdict]));
    for (const { kind, title, verdict } of verdictsOf(summary, name)) {
      if (isChange(kind, old.get(title), verdict)) {
        changes.push(`${name}, ${title}: ${old.get(title) ?? "not compared"} -> ${verdict}`);
      }
    }
    // Against the baseline of the same run, since the computer can be faster or slower.
    for (const part of ["readMs", "writeMs"]) {
      const [was, is] = [before, summary].map(
        (entry) => entry.speed[name]?.[part] / entry.speed["fast-xml-parser"]?.[part],
      );
      if (Math.abs(is / was - 1) > 0.25) {
        const [from, to] = [was, is].map((ratio) => ratio.toFixed(1));
        changes.push(`${name}, ${part} as a multiple of fast-xml-parser: ${from} -> ${to}`);
      }
    }
    for (const part of ["read", "both"]) {
      const [was, is] = [before.size[name]?.[part]?.gzip, size[name]?.[part]?.gzip];
      if (was !== is && !(Math.abs(is / was - 1) <= 0.05)) {
        changes.push(
          `${name}, size of ${part} with gzip: ${was ?? "none"} -> ${is ?? "none"} bytes`,
        );
      }
    }
  }
  console.log(`\nChanged since ${before.date} (${before.ours}):`);
  console.log(changes.length > 0 ? `  ${changes.join("\n  ")}` : "  nothing");
}
console.log(`\nEverything is in ${work}`);
if (failed.length > 0) {
  console.log(`FAILED, so not compared:\n  ${failed.join("\n  ")}`);
  process.exitCode = 1;
}

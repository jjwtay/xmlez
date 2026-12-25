/** The `dtd-to-xsd` command. */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import type { DtdToXsdResult } from "../types.js";
import { dtdToXsd } from "./convert.js";

/** Where {@link runCli} reads DTDs from and writes output to. */
export interface CliIo {
  /** Directory that relative paths are resolved against and printed relative to. */
  readonly cwd: string;
  /** Receives one line of normal output. */
  stdout(line: string): void;
  /** Receives one line of error output. */
  stderr(line: string): void;
  /** Fetches a DTD from an http(s) URL. Defaults to the global `fetch`. */
  readonly readUrl?: (url: string) => Promise<string>;
}

const USAGE = `Usage: dtd-to-xsd [options] <dtd>

Convert a DTD to XML Schema. The DTD and the files it refers to are read from
files, or fetched when their location is an http(s) URL.

Options:
  -o, --out <file>       Schema document to write (required). Those of other
                         namespaces are written next to it, with the prefix in
                         their name: wms.xsd and wms.xlink.xsd
      --namespace <uri>  Namespace of the elements without a prefix (default:
                         what the DTD declares with xmlns)
      --prefix <prefix>=<uri>
                         Namespace of a prefix that the DTD does not declare
                         (repeatable)
      --check            Exit with 1 if the output is out of date instead of
                         writing it
      --strict           Exit with 1 and write nothing when there are warnings
  -h, --help             Show this help
  -v, --version          Show the version

Exit codes: 0 success, 1 unreadable DTD, warnings with --strict or out-of-date
output, 2 usage error.

Then generate types with: xsd-codegen <out> --out <types>`;

class UsageError extends Error {}

const URL_LOCATION = /^https?:\/\//i;

async function readVersion(): Promise<string> {
  // src/internal/cli.ts and dist/internal/cli.js are both two levels below the package root.
  const manifest: unknown = JSON.parse(
    await readFile(new URL("../../package.json", import.meta.url), "utf8"),
  );
  return typeof manifest === "object" && manifest !== null
    ? String(Reflect.get(manifest, "version"))
    : "";
}

async function readIfExists(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8");
  } catch {
    return undefined;
  }
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.text();
}

/** A path relative to `cwd` when it is inside it; URLs and other paths unchanged. */
function displayPath(location: string, cwd: string): string {
  if (URL_LOCATION.test(location)) {
    return location;
  }
  const relative = path.relative(cwd, location);
  return relative === "" || relative.startsWith("..") || path.isAbsolute(relative)
    ? location
    : relative;
}

function parse(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        out: { type: "string", short: "o" },
        namespace: { type: "string" },
        prefix: { type: "string", multiple: true },
        check: { type: "boolean" },
        strict: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

function namespacesByPrefix(values: readonly string[]): Readonly<Record<string, string>> {
  return Object.fromEntries(
    values.map((value) => {
      const at = value.indexOf("=");
      if (at <= 0 || at === value.length - 1) {
        throw new UsageError(`--prefix must be <prefix>=<namespace>, got '${value}'`);
      }
      return [value.slice(0, at), value.slice(at + 1)];
    }),
  );
}

/** Prints the warnings; returns how many there are. */
function printWarnings({ diagnostics }: DtdToXsdResult, io: CliIo): number {
  for (const { location, severity, message } of diagnostics) {
    const at = location === undefined ? "" : `${displayPath(location, io.cwd)}: `;
    io.stderr(`${at}${severity}: ${message}`);
  }
  if (diagnostics.length > 0) {
    io.stderr(`Found ${diagnostics.length} warning${diagnostics.length === 1 ? "" : "s"}.`);
  }
  return diagnostics.length;
}

async function run(args: readonly string[], io: CliIo): Promise<number> {
  const { values, positionals } = parse(args);
  if (values.help === true) {
    io.stdout(USAGE);
    return 0;
  }
  if (values.version === true) {
    io.stdout(await readVersion());
    return 0;
  }
  const [dtd] = positionals;
  if (dtd === undefined || positionals.length > 1) {
    throw new UsageError("Pass one DTD file or URL");
  }
  if (values.out === undefined) {
    throw new UsageError("--out is required");
  }
  const outFile = path.resolve(io.cwd, values.out);
  const name = path.basename(outFile, ".xsd");
  if (`${name}.xsd` !== path.basename(outFile)) {
    throw new UsageError(`--out must end in .xsd, got '${values.out}'`);
  }
  const namespaces = namespacesByPrefix(values.prefix ?? []);

  const readUrl = io.readUrl ?? fetchText;
  let result: DtdToXsdResult;
  try {
    result = await dtdToXsd(URL_LOCATION.test(dtd) ? dtd : path.resolve(io.cwd, dtd), {
      name,
      namespaces,
      ...(values.namespace === undefined ? {} : { namespace: values.namespace }),
      load: (target) =>
        URL_LOCATION.test(target)
          ? readUrl(target)
          : readFile(target.startsWith("file:") ? fileURLToPath(target) : target, "utf8"),
    });
  } catch (error) {
    io.stderr(`dtd-to-xsd: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (printWarnings(result, io) > 0 && values.strict === true) {
    return 1;
  }

  const files = result.documents.map(({ location, xml }) => {
    const file = path.join(path.dirname(outFile), location);
    return { file, shown: displayPath(file, io.cwd), xml };
  });
  if (values.check === true) {
    const outdated: string[] = [];
    for (const { file, shown, xml } of files) {
      if ((await readIfExists(file)) !== xml) {
        outdated.push(shown);
      }
    }
    if (outdated.length > 0) {
      io.stderr(`${outdated.join(", ")}: out of date. Run dtd-to-xsd without --check to update.`);
      return 1;
    }
    io.stdout(`${displayPath(outFile, io.cwd)} is up to date`);
    return 0;
  }
  await mkdir(path.dirname(outFile), { recursive: true });
  for (const { file, shown, xml } of files) {
    await writeFile(file, xml);
    io.stdout(`Wrote ${shown}`);
  }
  return 0;
}

/**
 * Runs the `dtd-to-xsd` command line and resolves to its exit code: 0 on
 * success, 1 for an unreadable DTD, warnings with `--strict` or out-of-date
 * output, 2 for usage errors.
 *
 * @param args - The arguments after the command name, as in `process.argv.slice(2)`.
 * @param io - The working directory, and where output lines go.
 */
export async function runCli(args: readonly string[], io: CliIo): Promise<number> {
  try {
    return await run(args, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`dtd-to-xsd: ${error.message}`);
      io.stderr("Run dtd-to-xsd --help for usage.");
      return 2;
    }
    throw error;
  }
}

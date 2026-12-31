import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

import type { CodegenDiagnostic, CodegenStyle } from "../types.js";
import { generateTypesFromXsd } from "./generate.js";

/** Where {@link runCli} reads schemas from and writes output to. */
export interface CliIo {
  /** Directory that relative paths are resolved against and printed relative to. */
  readonly cwd: string;
  /** Receives one line of normal output. */
  stdout(line: string): void;
  /** Receives one line of error output. */
  stderr(line: string): void;
  /** Fetches a schema from an http(s) URL. Defaults to the global `fetch`. */
  readonly readUrl?: (url: string) => Promise<string>;
}

const USAGE = `Usage: xsd-codegen [options] <schema>

Generate TypeScript types, annotated for @xmlez/xml-docs, from an XML Schema.
The schema and the schemas it includes or imports are read from files, or
fetched when their location is an http(s) URL.

Options:
  -o, --out <file>       TypeScript module to write (required)
      --style <style>    interface, type or class (default: interface)
      --round-trip       Also write @xsd* tags, so that generateXsd from
                         @xmlez/xsd can write the schema back
      --no-json-schema   Leave out the tags for ts-json-schema-generator
                         (@minimum, @pattern, @default, ...)
      --kind-prefix <namespace>=<prefix>
                         Prefix the kinds of the namespace's elements, as in
                         "gx:Tour", to tell same-named elements of different
                         namespaces apart in unions (repeatable)
      --kind-name <element>=<kind>
                         The kind of one element, named as {namespace}local,
                         or local in no namespace (repeatable)
      --nil-attributes <drop|keep>
                         Whether an element with xsi:nil keeps its attributes,
                         in a type of its own in place of null (default: drop)
      --open-groups      Tag required references to abstract elements, so that
                         the parser can leave out members it does not know
      --numbers <native|exact>
                         Whether numbers are all number, or bigint and string
                         where number would lose digits (default: native)
      --ordered <type>   Keep the order of a type's elements in one array where
                         separate properties lose it. The type is named as
                         {namespace}local, or local in no namespace; * is every
                         type that loses an order (repeatable)
      --xml-default <type>/<element>=<JSON>
                         What the parser fills in for a required element, or
                         an attribute as <type>/@<attribute>, that is missing
                         or cannot be read, with its option errors. The type is
                         named as for --ordered (repeatable)
      --check            Exit with 1 if the output is out of date instead of
                         writing it
      --strict           Exit with 1 and write nothing when there are warnings
  -h, --help             Show this help
  -v, --version          Show the version

Exit codes: 0 success, 1 unreadable schema, a type that cannot be ordered, a
name that cannot have a default, warnings with --strict or out-of-date output,
2 usage error.

Then generate a parser with: xml-docs <out> --out <parser>`;

const STYLES: ReadonlySet<string> = new Set(["interface", "type", "class"]);

function isStyle(value: string): value is CodegenStyle {
  return STYLES.has(value);
}

class UsageError extends Error {}

const URL_LOCATION = /^https?:\/\//i;

async function readVersion(): Promise<string> {
  // src/internal/cli.ts and dist/internal/cli.js are both two levels below the package root.
  const manifest: unknown = JSON.parse(
    await readFile(new URL("../../package.json", import.meta.url), "utf8"),
  );
  const version: unknown =
    typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "version") : "";
  return String(version);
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

function formatDiagnostic(diagnostic: CodegenDiagnostic, cwd: string): string {
  const location =
    diagnostic.location === undefined ? "" : `${displayPath(diagnostic.location, cwd)}: `;
  return `${location}${diagnostic.severity}: ${diagnostic.message}`;
}

/**
 * Reads repeated `<key>=<value>` options. The last `=` separates them, since
 * namespace URIs can contain one.
 */
function pairs(
  values: readonly string[] | undefined,
  option: string,
  form: string,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const value of values ?? []) {
    const at = value.lastIndexOf("=");
    if (at <= 0 || at === value.length - 1) {
      throw new UsageError(`${option} must be ${form}, got '${value}'`);
    }
    result[value.slice(0, at)] = value.slice(at + 1);
  }
  return result;
}

/**
 * Reads repeated `<type>/<element>=<JSON>` options. The first `=` outside the
 * braces of a namespace separates them, since JSON can contain one too.
 */
function defaults(values: readonly string[] | undefined): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const value of values ?? []) {
    const [, name, json] = /^((?:\{[^{}]*\}|[^{}=])+)=(.*)$/s.exec(value) ?? [];
    if (name === undefined || json === undefined) {
      throw new UsageError(`--xml-default must be <type>/<element>=<JSON>, got '${value}'`);
    }
    try {
      const parsed: unknown = JSON.parse(json);
      // JSON.parse rounds an integer that number does not have.
      result[name] =
        /^\s*-?[0-9]+\s*$/.test(json) && !Number.isSafeInteger(parsed) ? BigInt(json) : parsed;
    } catch {
      throw new UsageError(`--xml-default must be <type>/<element>=<JSON>, got '${value}'`);
    }
  }
  return result;
}

function parse(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        out: { type: "string", short: "o" },
        style: { type: "string" },
        "round-trip": { type: "boolean" },
        "no-json-schema": { type: "boolean" },
        "kind-prefix": { type: "string", multiple: true },
        "kind-name": { type: "string", multiple: true },
        "nil-attributes": { type: "string" },
        "open-groups": { type: "boolean" },
        numbers: { type: "string" },
        ordered: { type: "string", multiple: true },
        "xml-default": { type: "string", multiple: true },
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
  if (values.out === undefined) {
    throw new UsageError("--out is required");
  }
  const [schema] = positionals;
  if (schema === undefined || positionals.length > 1) {
    throw new UsageError("Pass one schema file or URL");
  }
  const style = values.style ?? "interface";
  if (!isStyle(style)) {
    throw new UsageError(`--style must be interface, type or class, got '${style}'`);
  }
  const kindPrefixes = pairs(values["kind-prefix"], "--kind-prefix", "<namespace>=<prefix>");
  const kindNames = pairs(values["kind-name"], "--kind-name", "<element>=<kind>");

  const nilAttributes = values["nil-attributes"] ?? "drop";
  if (nilAttributes !== "drop" && nilAttributes !== "keep") {
    throw new UsageError(`--nil-attributes must be drop or keep, got '${nilAttributes}'`);
  }

  const numbers = values.numbers ?? "native";
  if (numbers !== "native" && numbers !== "exact") {
    throw new UsageError(`--numbers must be native or exact, got '${numbers}'`);
  }

  const ordered = values.ordered ?? [];
  if (ordered.length > 0 && values["round-trip"] === true) {
    throw new UsageError("--ordered cannot be used together with --round-trip");
  }

  const xmlDefaults = defaults(values["xml-default"]);

  const readUrl = io.readUrl ?? fetchText;
  const location = URL_LOCATION.test(schema) ? schema : path.resolve(io.cwd, schema);
  let result;
  try {
    result = await generateTypesFromXsd(location, {
      adapter: fastXmlParserAdapter,
      style,
      roundTrip: values["round-trip"] === true,
      jsonSchema: values["no-json-schema"] !== true,
      kindPrefixes,
      kindNames,
      nilAttributes,
      openGroups: values["open-groups"] === true,
      numbers,
      ordered,
      xmlDefaults,
      load: (target) =>
        URL_LOCATION.test(target)
          ? readUrl(target)
          : readFile(target.startsWith("file:") ? fileURLToPath(target) : target, "utf8"),
    });
  } catch (error) {
    io.stderr(`xsd-codegen: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  const warnings = result.diagnostics;
  for (const diagnostic of warnings) {
    io.stderr(formatDiagnostic(diagnostic, io.cwd));
  }
  if (warnings.length > 0) {
    io.stderr(`Found ${warnings.length} warning${warnings.length === 1 ? "" : "s"}.`);
    if (values.strict === true) {
      return 1;
    }
  }

  const outFile = path.resolve(io.cwd, values.out);
  const displayName = displayPath(outFile, io.cwd);
  if (values.check === true) {
    if ((await readIfExists(outFile)) === result.code) {
      io.stdout(`${displayName} is up to date`);
      return 0;
    }
    io.stderr(`${displayName} is out of date. Run xsd-codegen without --check to update it.`);
    return 1;
  }
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, result.code);
  io.stdout(`Wrote ${displayName}`);
  return 0;
}

/**
 * Runs the `xsd-codegen` command line and resolves to its exit code: 0 on
 * success, 1 for an unreadable schema, warnings with `--strict` or
 * out-of-date output, 2 for usage errors.
 *
 * @param args - The arguments after the command name, as in `process.argv.slice(2)`.
 * @param io - The working directory, and where output lines go.
 */
export async function runCli(args: readonly string[], io: CliIo): Promise<number> {
  try {
    return await run(args, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`xsd-codegen: ${error.message}`);
      io.stderr("Run xsd-codegen --help for usage.");
      return 2;
    }
    throw error;
  }
}

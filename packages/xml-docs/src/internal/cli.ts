import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import type { EmitOptions, XmlDocsDiagnostic } from "../types.js";
import { generate } from "./generate.js";

/** Where {@link runCli} reads paths from and writes output to. */
export interface CliIo {
  /** Directory that relative paths are resolved against and printed relative to. */
  readonly cwd: string;
  /** Receives one line of normal output. */
  stdout(line: string): void;
  /** Receives one line of error output. */
  stderr(line: string): void;
}

const USAGE = `Usage: xml-docs [options] [files...]

Generate typed XML parse/build functions from @xml* JSDoc annotations.

Options:
  -o, --out <file>              Generated module to write (required)
  -p, --project <tsconfig>      Use this tsconfig's compiler options; with no
                                files, scan all of its files
      --adapter-module <name>   Module providing adapter types (XmlReadOptions
                                and XmlWriteOptions among them), helpers and
                                XmlDataError
                                (default: @xmlez/adapter)
      --import-extension <ext>  Extension for imports of annotated files:
                                .js, .ts or none (default: .js)
      --check                   Exit with 1 if the output is out of date
                                instead of writing it
  -h, --help                    Show this help
  -v, --version                 Show the version

Exit codes: 0 success, 1 annotation errors or out-of-date output, 2 usage error.`;

const IMPORT_EXTENSIONS: Readonly<Record<string, NonNullable<EmitOptions["importExtension"]>>> = {
  ".js": ".js",
  ".ts": ".ts",
  none: "",
};

class UsageError extends Error {}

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

/** A path relative to `cwd` when it is inside it, otherwise absolute. */
function displayPath(file: string, cwd: string): string {
  const relative = path.relative(cwd, file);
  return relative === "" || relative.startsWith("..") || path.isAbsolute(relative)
    ? file
    : relative;
}

function formatDiagnostic(diagnostic: XmlDocsDiagnostic, cwd: string): string {
  const file = displayPath(diagnostic.file, cwd);
  return `${file}:${diagnostic.line}:${diagnostic.column} - error: ${diagnostic.message}`;
}

function parse(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        out: { type: "string", short: "o" },
        project: { type: "string", short: "p" },
        "adapter-module": { type: "string" },
        "import-extension": { type: "string" },
        check: { type: "boolean" },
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
  if (positionals.length === 0 && values.project === undefined) {
    throw new UsageError("No input: pass files or --project");
  }
  const extensionArg = values["import-extension"] ?? ".js";
  const importExtension = IMPORT_EXTENSIONS[extensionArg];
  if (importExtension === undefined) {
    throw new UsageError(`--import-extension must be .js, .ts or none, got '${extensionArg}'`);
  }

  const resolve = (file: string): string => path.resolve(io.cwd, file);
  const outFile = resolve(values.out);
  const result = generate({
    outFile,
    importExtension,
    cwd: io.cwd,
    ...(positionals.length === 0 ? {} : { files: positionals.map(resolve) }),
    ...(values.project === undefined ? {} : { project: resolve(values.project) }),
    ...(values["adapter-module"] === undefined ? {} : { adapterModule: values["adapter-module"] }),
  });

  if (result.diagnostics.length > 0) {
    for (const diagnostic of result.diagnostics) {
      io.stderr(formatDiagnostic(diagnostic, io.cwd));
    }
    const count = result.diagnostics.length;
    io.stderr(`Found ${count} error${count === 1 ? "" : "s"}.`);
    return 1;
  }

  const displayName = displayPath(outFile, io.cwd);
  if (values.check === true) {
    if ((await readIfExists(outFile)) === result.code) {
      io.stdout(`${displayName} is up to date`);
      return 0;
    }
    io.stderr(`${displayName} is out of date. Run xml-docs without --check to update it.`);
    return 1;
  }
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, result.code);
  io.stdout(`Wrote ${displayName}`);
  return 0;
}

/**
 * Runs the `xml-docs` command line and resolves to its exit code: 0 on
 * success, 1 for annotation errors or out-of-date output, 2 for usage errors.
 *
 * @param args - The arguments after the command name, as in `process.argv.slice(2)`.
 * @param io - The working directory, and where output lines go.
 * @example
 * ```ts
 * process.exitCode = await runCli(process.argv.slice(2), {
 *   cwd: process.cwd(),
 *   stdout: (line) => console.log(line),
 *   stderr: (line) => console.error(line),
 * });
 * ```
 */
export async function runCli(args: readonly string[], io: CliIo): Promise<number> {
  try {
    return await run(args, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`xml-docs: ${error.message}`);
      io.stderr("Run xml-docs --help for usage.");
      return 2;
    }
    throw error;
  }
}

import { ScriptTarget } from "typescript/ast";
import {
  API,
  ModuleKind,
  ModuleResolutionKind,
  flattenDiagnosticMessage,
  type Program,
  type RawCompilerOptions,
} from "typescript/sync";

import type {
  ExtractModelOptions,
  ExtractModelResult,
  GenerateFromProgramOptions,
  GenerateOptions,
  GenerateResult,
  ProgramOptions,
  XmlDocsDiagnostic,
} from "../types.js";
import { emit } from "./emit.js";
import { extract } from "./extract.js";

const DEFAULT_COMPILER_OPTIONS: RawCompilerOptions = {
  target: ScriptTarget.ES2022,
  module: ModuleKind.NodeNext,
  moduleResolution: ModuleResolutionKind.NodeNext,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
};

/** Generates parse/build functions for the `@xmlRoot` types of an existing program. */
export function generateFromProgram(
  program: Program,
  options: GenerateFromProgramOptions,
): GenerateResult {
  const { model, diagnostics } = extract(program, options.files ?? program.getRootFileNames());
  return diagnostics.length > 0
    ? { code: "", diagnostics }
    : { code: emit(model, options), diagnostics };
}

/** Reads the annotations of every exported type and scalar alias of an existing program's files. */
export function extractModel(
  program: Program,
  options: ExtractModelOptions = {},
): ExtractModelResult {
  return extract(program, options.files ?? program.getRootFileNames(), { all: true });
}

/**
 * Runs `fn` on a program over `files` (or a tsconfig's files), using a
 * TypeScript API process started and closed here. Problems with the tsconfig
 * are returned as diagnostics instead.
 */
function withProgram<T>(
  options: ProgramOptions,
  fn: (program: Program, files: readonly string[]) => T,
): T | readonly XmlDocsDiagnostic[] {
  if (options.files === undefined && options.project === undefined) {
    throw new TypeError("files or a project are required");
  }
  const api = new API({ cwd: options.cwd });
  try {
    let compilerOptions: RawCompilerOptions = DEFAULT_COMPILER_OPTIONS;
    let projectFiles: readonly string[] = [];
    if (options.project !== undefined) {
      const config = api.parseConfigFile(options.project);
      if (config.errors.length > 0) {
        return config.errors.map((error) => ({
          file: error.fileName ?? options.project ?? "",
          line: (error.startPosition?.line ?? 0) + 1,
          column: (error.startPosition?.character ?? 0) + 1,
          message: flattenDiagnosticMessage(error, "\n"),
        }));
      }
      compilerOptions = config.options;
      projectFiles = config.fileNames;
    }
    const files = options.files ?? projectFiles;
    const program = api.createProgram([...new Set([...projectFiles, ...files])], {
      ...compilerOptions,
      ...options.compilerOptions,
    });
    return fn(program, files);
  } finally {
    api.close();
  }
}

/**
 * Generates parse/build functions for the `@xmlRoot` types in `files` (or in a
 * tsconfig's files), using a TypeScript API process started and closed here.
 */
export function generate(options: GenerateOptions): GenerateResult {
  if (options.files === undefined && options.project === undefined) {
    throw new TypeError("generate() requires files or a project");
  }
  const result = withProgram(options, (program, files) =>
    generateFromProgram(program, { ...options, files }),
  );
  return isDiagnostics(result) ? { code: "", diagnostics: result } : result;
}

/**
 * Reads the annotations of every exported type and scalar alias in `files`
 * (or in a tsconfig's files), using a TypeScript API process started and
 * closed here.
 */
export function extractModelFromFiles(options: ProgramOptions): ExtractModelResult {
  if (options.files === undefined && options.project === undefined) {
    throw new TypeError("extractModelFromFiles() requires files or a project");
  }
  const result = withProgram(options, (program, files) => extractModel(program, { files }));
  return isDiagnostics(result)
    ? { model: { types: [], aliases: [], roots: new Map() }, diagnostics: result }
    : result;
}

function isDiagnostics(value: unknown): value is readonly XmlDocsDiagnostic[] {
  return Array.isArray(value);
}

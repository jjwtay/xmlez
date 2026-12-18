import { ScriptTarget } from "typescript/ast";
import {
  API,
  ModuleKind,
  ModuleResolutionKind,
  type Program,
  type RawCompilerOptions,
} from "typescript/sync";

import type { GenerateFromProgramOptions, GenerateOptions, GenerateResult } from "../types.js";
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

/**
 * Generates parse/build functions for the `@xmlRoot` types in `files`, using a
 * TypeScript API process that is started and closed by this call.
 */
export function generate(options: GenerateOptions): GenerateResult {
  const api = new API({ cwd: options.cwd });
  try {
    const program = api.createProgram(options.files, {
      ...DEFAULT_COMPILER_OPTIONS,
      ...options.compilerOptions,
    });
    return generateFromProgram(program, options);
  } finally {
    api.close();
  }
}

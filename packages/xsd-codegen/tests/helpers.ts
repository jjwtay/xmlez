import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { ScriptTarget } from "typescript/ast";
import {
  API,
  ModuleKind,
  ModuleResolutionKind,
  flattenDiagnosticMessage,
  type Program,
  type RawCompilerOptions,
} from "typescript/sync";

/**
 * Test projects are written inside the package (and git-ignored) so that
 * `@xmlez/adapter` resolves from them exactly as it would for a real consumer.
 */
const TEMP_ROOT: string = path.join(path.dirname(fileURLToPath(import.meta.url)), ".tmp");

export const STRICT_OPTIONS: RawCompilerOptions = {
  target: ScriptTarget.ES2022,
  module: ModuleKind.NodeNext,
  moduleResolution: ModuleResolutionKind.NodeNext,
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  noImplicitReturns: true,
  verbatimModuleSyntax: true,
  skipLibCheck: true,
  noEmit: true,
  types: [],
  customConditions: ["@xmlez/source"],
};

export interface TestProject {
  readonly dir: string;
  file(name: string): string;
  write(name: string, text: string): Promise<string>;
  /** Runs `fn` with a program over the named files. */
  withProgram<T>(names: readonly string[], fn: (program: Program) => T): T;
  /** Type-checks the named files and returns flattened error messages. */
  typeErrors(names: readonly string[]): string[];
  /** Imports a TypeScript module from the project (types are erased by the test runner). */
  load(name: string): Promise<LoadedModule>;
}

type AnyFunction = (...args: readonly unknown[]) => unknown;

function isFunction(value: unknown): value is AnyFunction {
  return typeof value === "function";
}

export interface LoadedModule {
  fn(name: string): AnyFunction;
}

export async function createTestProject(
  files: Readonly<Record<string, string>>,
): Promise<TestProject> {
  await mkdir(TEMP_ROOT, { recursive: true });
  const dir = await mkdtemp(path.join(TEMP_ROOT, "project-"));
  const file = (name: string): string => path.join(dir, name);
  const write = async (name: string, text: string): Promise<string> => {
    await mkdir(path.dirname(file(name)), { recursive: true });
    await writeFile(file(name), text);
    return file(name);
  };
  for (const [name, text] of Object.entries(files)) {
    await write(name, text);
  }
  const withProgram = <T>(names: readonly string[], fn: (program: Program) => T): T => {
    const api = new API({ cwd: dir });
    try {
      return fn(api.createProgram(names.map(file), STRICT_OPTIONS));
    } finally {
      api.close();
    }
  };
  return {
    dir,
    file,
    write,
    withProgram,
    typeErrors: (names) =>
      withProgram(names, (program) =>
        [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()].map(
          (diagnostic) => flattenDiagnosticMessage(diagnostic, "\n"),
        ),
      ),
    async load(name) {
      const loaded: Record<string, unknown> = { ...(await import(pathToFileURL(file(name)).href)) };
      return {
        fn(exportName: string): AnyFunction {
          const value = loaded[exportName];
          if (!isFunction(value)) {
            throw new Error(`${name} has no exported function ${exportName}`);
          }
          return value;
        },
      };
    },
  };
}

import type { RawCompilerOptions } from "typescript/sync";

/** A problem with the annotations, located in the annotated source. */
export interface XmlDocsDiagnostic {
  readonly file: string;
  /** 1-based. */
  readonly line: number;
  /** 1-based. */
  readonly column: number;
  readonly message: string;
}

/** Generated module source, or diagnostics explaining why none was generated. */
export interface GenerateResult {
  /** The generated TypeScript module; empty when there are diagnostics. */
  readonly code: string;
  readonly diagnostics: readonly XmlDocsDiagnostic[];
}

export interface EmitOptions {
  /** Where the generated module will be written; imports are relative to it. */
  readonly outFile: string;
  /** Module providing the adapter types and helpers. Defaults to `"@xmlez/adapter"`. */
  readonly adapterModule?: string;
  /** Extension used when importing annotated source files. Defaults to `".js"`. */
  readonly importExtension?: ".js" | ".ts" | "";
}

export interface GenerateFromProgramOptions extends EmitOptions {
  /** Files to scan for `@xmlRoot` types. Defaults to the program's root files. */
  readonly files?: readonly string[];
}

export interface GenerateOptions extends EmitOptions {
  /** Files to scan for `@xmlRoot` types; they are also the program's root files. */
  readonly files: readonly string[];
  /** Merged over strict NodeNext defaults. */
  readonly compilerOptions?: RawCompilerOptions;
  /** Working directory of the TypeScript API process. */
  readonly cwd?: string;
}

import type { RawCompilerOptions } from "typescript/sync";

import type { DocumentModel } from "./internal/model.js";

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

/** How the generated module is written. */
export interface EmitOptions {
  /** Where the generated module will be written; imports are relative to it. */
  readonly outFile: string;
  /**
   * Module providing the adapter types (`XmlReadOptions` and
   * `XmlWriteOptions` among them), helpers and `XmlDataError`. Defaults to `"@xmlez/adapter"`.
   */
  readonly adapterModule?: string;
  /** Extension used when importing annotated source files. Defaults to `".js"`. */
  readonly importExtension?: ".js" | ".ts" | "";
}

/** Options for {@link generateFromProgram}. */
export interface GenerateFromProgramOptions extends EmitOptions {
  /** Files to scan for `@xmlRoot` types. Defaults to the program's root files. */
  readonly files?: readonly string[];
}

/** How to create the TypeScript program that annotated files are read from. */
export interface ProgramOptions {
  /**
   * Files to scan for annotated types; they are also root files of the program.
   * Defaults to the files of {@link project}. At least one of the two is required.
   */
  readonly files?: readonly string[];
  /** A tsconfig.json whose compiler options and files are used. */
  readonly project?: string;
  /** Merged over the tsconfig's options, or over strict NodeNext defaults without one. */
  readonly compilerOptions?: RawCompilerOptions;
  /** Working directory of the TypeScript API process. */
  readonly cwd?: string;
}

/** Options for {@link generate}: where to read the types, and how to write the module. */
export interface GenerateOptions extends EmitOptions, ProgramOptions {}

/** Options for {@link extractModel}. */
export interface ExtractModelOptions {
  /** Files whose exported types and aliases are described. Defaults to the program's root files. */
  readonly files?: readonly string[];
}

/**
 * The annotations of every exported type and scalar alias of some files, as
 * read by xml-docs; for tools that build on them, such as `@xmlez/xsd`.
 */
export interface ExtractModelResult {
  readonly model: DocumentModel;
  readonly diagnostics: readonly XmlDocsDiagnostic[];
}

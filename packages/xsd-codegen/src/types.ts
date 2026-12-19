import type { SchemaDiagnostic } from "@xmlez/xsd";

/** How declarations are written. */
export type CodegenStyle = "interface" | "type" | "class";

export interface CodegenOptions {
  /**
   * `"interface"` (the default) writes `interface X extends Base { … }`;
   * `"type"` writes `type X = Base & { … }`; `"class"` writes
   * `class X extends Base { … }`, constructed with `new X(fields)`.
   */
  readonly style?: CodegenStyle;
}

/** A schema construct the generated types cannot represent exactly. */
export type CodegenDiagnostic = SchemaDiagnostic;

export interface CodegenResult {
  /** The generated TypeScript module. */
  readonly code: string;
  readonly diagnostics: readonly CodegenDiagnostic[];
}

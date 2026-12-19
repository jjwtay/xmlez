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
  /**
   * Also write `@xsd*` tags recording what TypeScript cannot say (content
   * models, schema types, attribute groups, global elements, documents), so
   * that `generateXsd` from `@xmlez/xsd` writes the schema back.
   */
  readonly roundTrip?: boolean;
  /**
   * Write the JSDoc tags ts-json-schema-generator reads (`@minimum`,
   * `@pattern`, `@default`, …) for the schema's facets, occurrences and
   * defaults. Defaults to `true`. With `roundTrip`, `@xsd*` tags then leave
   * out what these tags say exactly, since `generateXsd` reads them too.
   */
  readonly jsonSchema?: boolean;
}

/** A schema construct the generated types cannot represent exactly. */
export type CodegenDiagnostic = SchemaDiagnostic;

export interface CodegenResult {
  /** The generated TypeScript module. */
  readonly code: string;
  readonly diagnostics: readonly CodegenDiagnostic[];
}

import type { SchemaDiagnostic } from "@xmlez/xsd";

/** How declarations are written. */
export type CodegenStyle = "interface" | "type" | "class";

/** Options for {@link generateTypes} and {@link generateTypesFromXsd}. */
export interface CodegenOptions {
  /**
   * `"interface"` (the default) writes `interface X extends Base { … }`;
   * `"type"` writes `type X = Base & { … }`; `"class"` writes
   * `class X extends Base { … }`, constructed with `new X(fields)`.
   *
   * @defaultValue `"interface"`
   */
  readonly style?: CodegenStyle;
  /**
   * Also write `@xsd*` tags recording what TypeScript cannot say (content
   * models, schema types, attribute groups, global elements, documents), so
   * that `generateXsd` from `@xmlez/xsd` writes the schema back.
   *
   * @defaultValue `false`
   */
  readonly roundTrip?: boolean;
  /**
   * Write the JSDoc tags ts-json-schema-generator reads (`@minimum`,
   * `@pattern`, `@default`, …) for the schema's facets, occurrences and
   * defaults. Defaults to `true`. With `roundTrip`, `@xsd*` tags then leave
   * out what these tags say exactly, since `generateXsd` reads them too.
   *
   * @defaultValue `true`
   */
  readonly jsonSchema?: boolean;
}

/** A schema construct the generated types cannot represent exactly. */
export type CodegenDiagnostic = SchemaDiagnostic;

/** The generated module and what it could not represent. */
export interface CodegenResult {
  /** The generated TypeScript module. */
  readonly code: string;
  /** Warnings, with the location of the schema document they concern. */
  readonly diagnostics: readonly CodegenDiagnostic[];
}

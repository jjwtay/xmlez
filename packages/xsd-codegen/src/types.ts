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
  /**
   * Prefixes for the kinds of elements, by namespace URI: with
   * `{ "http://www.google.com/kml/ext/2.2": "gx" }`, every element of that
   * namespace has a kind such as `"gx:Tour"`, and the elements of other
   * namespaces keep their local names (`"Placemark"`). Use it when a union
   * has same-named elements of different namespaces, which would otherwise
   * share a kind.
   *
   * @defaultValue `{}`
   */
  readonly kindPrefixes?: Readonly<Record<string, string>>;
  /**
   * Kinds of single elements, by Clark name (`"{namespace}local"`, or
   * `"local"` for an element in no namespace). An entry applies to the
   * element wherever it appears, and wins over `kindPrefixes`.
   *
   * @defaultValue `{}`
   */
  readonly kindNames?: Readonly<Record<string, string>>;
  /**
   * What the types of nillable elements say about their attributes when they
   * are nil (`xsi:nil="true"`): `"drop"` writes `Depth | null`, and the
   * attributes are lost; `"keep"` writes `Depth | DepthNil`, where `DepthNil`
   * has the attributes of `Depth` and `nil: true`. An element whose type has no
   * attributes is `null` in both.
   *
   * @defaultValue `"drop"`
   */
  readonly nilAttributes?: "drop" | "keep";
  /**
   * Write `@xmlOpenGroup` on a property that is a required reference to an
   * abstract substitution group head, to which other schemas can add members.
   * The types stay the same. A parser generated from them can then leave out an
   * element with a member that it does not know, with the read option
   * `unknownMembers: "leaveOut"`.
   *
   * @defaultValue `false`
   */
  readonly openGroups?: boolean;
  /**
   * What the numbers of the schema are in TypeScript. `"native"` makes all of
   * them `number`. `"exact"` keeps every digit: an integer type is a `bigint`,
   * unless its range has only integers that `number` has, and `decimal` is a
   * `string` with `@xmlDecimal`. `float` and `double` are `number` in both.
   *
   * `JSON.stringify` throws for a `bigint`.
   *
   * @defaultValue `"native"`
   */
  readonly numbers?: "native" | "exact";
  /**
   * Types that keep the order of their elements where separate properties lose
   * it, by Clark name (`"{namespace}local"`, or `"local"` in no namespace). An
   * element with a type of its own is named by its own name. `"*"` stands for
   * every type that loses an order and can keep it.
   *
   * Such a type has one array, `items`, for the elements whose order is lost,
   * as for a repeated choice; the elements around them keep their properties.
   * It is an error to name a type that is unknown, has no order to keep, or
   * cannot keep it, and to use this together with `roundTrip`.
   *
   * @defaultValue `[]`
   */
  readonly ordered?: readonly string[];
  /**
   * What a parser fills in for a required element or attribute that is missing
   * or cannot be read, with the read option `errors: "report"` or `"ignore"`:
   * JSON of its type, written as the tag `@xmlDefault`. A `bigint` can stand
   * for an integer that `number` would round.
   *
   * A name has the type and then the element, or the attribute with an `@`:
   * `"{namespace}Type/element"` or `"{namespace}Type/@attribute"`, without
   * braces in no namespace. An element with a type of its own is named by its
   * own name, as for `ordered`. The type is the one that declares it, and the
   * types that extend that one have the default too. A type that restricts
   * another is named itself.
   *
   * It is an error to name what the schema does not have, and an element or
   * attribute that is optional, repeated or a union of object types.
   *
   * @defaultValue `{}`
   * @example
   * ```ts
   * const xmlDefaults = {
   *   "{urn:example}Provider/contact": {},
   *   "{urn:example}Provider/@id": "",
   * };
   * ```
   */
  readonly xmlDefaults?: Readonly<Record<string, unknown>>;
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

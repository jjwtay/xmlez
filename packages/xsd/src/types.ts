import type { XmlAdapter } from "@xmlez/adapter";

import type {
  Attribute,
  AttributeGroup,
  ComplexType,
  Element,
  Group,
  Schema,
  SimpleType,
} from "./model.js";

/** An XSD 1.1-only construct found by `findXsd11Features`. */
export interface Xsd11Feature {
  /** Location, e.g. `/schema/complexType[2]/assert[0]` or `/schema/@defaultAttributes`. */
  readonly path: string;
  /** What was found, e.g. `assert element` or `notQName attribute`. */
  readonly feature: string;
}

/** A problem found while loading a schema set. */
export interface SchemaDiagnostic {
  readonly severity: "error" | "warning";
  readonly message: string;
  /** The schema document it concerns. */
  readonly location?: string;
}

/** A loaded schema document and the context needed to resolve its QNames. */
export interface SchemaDocument {
  /** Where it was loaded from, resolved against the including document. */
  readonly location: string;
  readonly schema: Schema;
  /** Its target namespace; for a chameleon include, the including schema's. */
  readonly targetNamespace: string | undefined;
  /** Namespace declarations on `<schema>`, by prefix (`""` for the default namespace). */
  readonly namespaces: Readonly<Record<string, string>>;
}

/** A top-level schema component and the document that declares it. */
export interface SchemaComponent<T> {
  /** Its qualified name as a Clark name, `{namespace}local` or `local`. */
  readonly key: string;
  readonly node: T;
  readonly document: SchemaDocument;
  /** The component that this one replaces, when it comes from `xs:redefine`. */
  readonly redefines?: SchemaComponent<T>;
}

/**
 * Schema documents loaded together, with their top-level components indexed by
 * Clark name. Maps keep document order.
 */
export interface SchemaSet {
  readonly documents: readonly SchemaDocument[];
  readonly elements: ReadonlyMap<string, SchemaComponent<Element>>;
  /** Simple and complex types, which share one symbol space. */
  readonly types: ReadonlyMap<string, SchemaComponent<SimpleType | ComplexType>>;
  readonly groups: ReadonlyMap<string, SchemaComponent<Group>>;
  readonly attributeGroups: ReadonlyMap<string, SchemaComponent<AttributeGroup>>;
  readonly attributes: ReadonlyMap<string, SchemaComponent<Attribute>>;
  /** Direct and indirect members of each substitution group, by head element. */
  readonly substitutionGroups: ReadonlyMap<string, readonly string[]>;
  readonly diagnostics: readonly SchemaDiagnostic[];
  /** Resolves a QName written in `document` to a Clark name, or `undefined` for an unknown prefix. */
  resolveQName(qname: string, document: SchemaDocument): string | undefined;
}

/** Options for {@link loadSchemaSet}. */
export interface LoadSchemaSetOptions {
  /** Parses each schema document. */
  readonly adapter: XmlAdapter;
  /**
   * Returns the XML of a schema document, given its resolved location: a
   * file path or URL, resolved against the location of the document that
   * includes or imports it. Read files or `fetch` URLs here.
   */
  readonly load: (location: string) => string | Promise<string>;
}

/** Options for {@link generateXsd} and {@link generateXsdFromFiles}. */
export interface GenerateXsdOptions {
  /** Serializes the schema documents. */
  readonly adapter: XmlAdapter;
}

/** A schema document written from annotated TypeScript. */
export interface GeneratedSchema {
  /** Its location: from `@xsdSchema`, or the namespace's prefix with `.xsd`. */
  readonly location: string;
  readonly targetNamespace: string | undefined;
  readonly schema: Schema;
  /** The document's XML, indented, with an XML declaration. */
  readonly xml: string;
}

/** The schema documents written, and problems reading the TypeScript or its tags. */
export interface GenerateXsdResult {
  /** One document per target namespace; the first holds the first root element. */
  readonly documents: readonly GeneratedSchema[];
  /** Errors (then there are no documents) and warnings about tags. */
  readonly diagnostics: readonly SchemaDiagnostic[];
}

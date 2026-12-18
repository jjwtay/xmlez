/**
 * XML Schema 1.1 (a superset of 1.0) as `@xmlez/xml-docs` interfaces: one
 * interface per XSD element, discriminated by `kind`, which is also the
 * element's local name. Where XSD allows sibling elements to interleave, they
 * are kept in one array in document order.
 *
 * Every element also has an optional `id` and `otherAttributes`, which holds
 * attributes not modelled here: attributes from other namespaces and, on the
 * schema element, namespace declarations (needed to resolve QName values such
 * as `type="tns:Address"`). QName and list values are kept as written.
 *
 * Run `npm run generate` after changing this file.
 */
import type { XmlNode } from "@xmlez/adapter";

/** Value of `maxOccurs`. */
export type MaxOccurs = number | "unbounded";
export type Form = "qualified" | "unqualified";
export type ProcessContents = "skip" | "lax" | "strict";

// ---------------------------------------------------------------------------
// Unions of elements that may appear together, in document order.
// ---------------------------------------------------------------------------

/** Children of `<schema>`. */
export type SchemaContent =
  | Include
  | Import
  | Redefine
  | Override
  | Annotation
  | DefaultOpenContent
  | SimpleType
  | ComplexType
  | Group
  | AttributeGroup
  | Element
  | Attribute
  | Notation;

/** Components that `<redefine>` may contain. */
export type Redefinable = Annotation | SimpleType | ComplexType | Group | AttributeGroup;

/** Components that `<override>` (XSD 1.1) may contain. */
export type Overridable = Redefinable | Element | Attribute | Notation;

/** Children of `<annotation>`. */
export type AnnotationItem = Appinfo | Documentation;

/** The model group of a complex type or a named group. */
export type TypeDefParticle = Group | All | Choice | Sequence;

/** The model group of a named group definition. */
export type GroupParticle = All | Choice | Sequence;

/** Children of `<sequence>` and `<choice>`. */
export type NestedParticle = Element | Group | Choice | Sequence | Any;

/** Children of `<all>` (`any` and `group` are XSD 1.1). */
export type AllParticle = Element | Any | Group;

/** Attribute declarations and attribute group references, in document order. */
export type AttributeDeclaration = Attribute | AttributeGroup;

/** An anonymous type definition inside an element or alternative. */
export type LocalTypeDefinition = SimpleType | ComplexType;

/** The variety of a simple type. */
export type SimpleDerivation = SimpleTypeRestriction | List | Union;

export type SimpleContentDerivation = SimpleContentRestriction | SimpleContentExtension;

export type ComplexContentDerivation = ComplexContentRestriction | ComplexContentExtension;

export type IdentityConstraint = Unique | Key | Keyref;

/** Constraining facets (`assertion` and `explicitTimezone` are XSD 1.1). */
export type Facet =
  | MinExclusive
  | MinInclusive
  | MaxExclusive
  | MaxInclusive
  | TotalDigits
  | FractionDigits
  | Length
  | MinLength
  | MaxLength
  | Enumeration
  | WhiteSpace
  | Pattern
  | Assertion
  | ExplicitTimezone;

// ---------------------------------------------------------------------------
// Schema and composition
// ---------------------------------------------------------------------------

/**
 * @xmlRoot schema
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface Schema {
  /** @xmlKind */
  readonly kind: "schema";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly targetNamespace?: string;
  /** @xmlAttribute */
  readonly version?: string;
  /** @xmlAttribute */
  readonly finalDefault?: string;
  /** @xmlAttribute */
  readonly blockDefault?: string;
  /** @xmlAttribute */
  readonly attributeFormDefault?: Form;
  /** @xmlAttribute */
  readonly elementFormDefault?: Form;
  /** XSD 1.1. @xmlAttribute */
  readonly xpathDefaultNamespace?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly defaultAttributes?: string;
  /** @xmlAttribute xml:lang */
  readonly lang?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly content: readonly SchemaContent[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Include {
  /** @xmlKind */
  readonly kind: "include";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly schemaLocation: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Import {
  /** @xmlKind */
  readonly kind: "import";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly namespace?: string;
  /** @xmlAttribute */
  readonly schemaLocation?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Redefine {
  /** @xmlKind */
  readonly kind: "redefine";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly schemaLocation: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly content: readonly Redefinable[];
}

/**
 * XSD 1.1.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface Override {
  /** @xmlKind */
  readonly kind: "override";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly schemaLocation: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly content: readonly Overridable[];
}

/**
 * XSD 1.1.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface DefaultOpenContent {
  /** @xmlKind */
  readonly kind: "defaultOpenContent";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly appliesToEmpty?: boolean;
  /** @xmlAttribute */
  readonly mode?: "interleave" | "suffix";
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly any: Any;
}

/**
 * XSD 1.1.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface OpenContent {
  /** @xmlKind */
  readonly kind: "openContent";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly mode?: "none" | "interleave" | "suffix";
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly any?: Any;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Notation {
  /** @xmlKind */
  readonly kind: "notation";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name: string;
  /** @xmlAttribute */
  readonly public?: string;
  /** @xmlAttribute */
  readonly system?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

// ---------------------------------------------------------------------------
// Annotations
// ---------------------------------------------------------------------------

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Annotation {
  /** @xmlKind */
  readonly kind: "annotation";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly items: readonly AnnotationItem[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Appinfo {
  /** @xmlKind */
  readonly kind: "appinfo";
  /** @xmlAttribute */
  readonly source?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  /**
   * Arbitrary XML content.
   * @xmlAny
   */
  readonly content?: readonly XmlNode[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Documentation {
  /** @xmlKind */
  readonly kind: "documentation";
  /** @xmlAttribute */
  readonly source?: string;
  /** @xmlAttribute xml:lang */
  readonly lang?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  /**
   * Arbitrary XML content.
   * @xmlAny
   */
  readonly content?: readonly XmlNode[];
}

// ---------------------------------------------------------------------------
// Declarations
// ---------------------------------------------------------------------------

/**
 * A global element declaration, a local element declaration, or an element
 * reference (`ref`), depending on where it appears.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface Element {
  /** @xmlKind */
  readonly kind: "element";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** @xmlAttribute */
  readonly ref?: string;
  /** @xmlAttribute */
  readonly type?: string;
  /** Space-separated QNames (several only in XSD 1.1). @xmlAttribute */
  readonly substitutionGroup?: string;
  /** @xmlAttribute */
  readonly minOccurs?: number;
  /** @xmlAttribute */
  readonly maxOccurs?: MaxOccurs;
  /** @xmlAttribute */
  readonly default?: string;
  /** @xmlAttribute */
  readonly fixed?: string;
  /** @xmlAttribute */
  readonly nillable?: boolean;
  /** @xmlAttribute */
  readonly abstract?: boolean;
  /** @xmlAttribute */
  readonly final?: string;
  /** @xmlAttribute */
  readonly block?: string;
  /** @xmlAttribute */
  readonly form?: Form;
  /** XSD 1.1. @xmlAttribute */
  readonly targetNamespace?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly typeDefinition?: LocalTypeDefinition;
  /**
   * XSD 1.1 conditional type assignment.
   * @xmlElement alternative
   */
  readonly alternatives?: readonly Alternative[];
  readonly identityConstraints?: readonly IdentityConstraint[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Attribute {
  /** @xmlKind */
  readonly kind: "attribute";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** @xmlAttribute */
  readonly ref?: string;
  /** @xmlAttribute */
  readonly type?: string;
  /** @xmlAttribute */
  readonly use?: "optional" | "prohibited" | "required";
  /** @xmlAttribute */
  readonly default?: string;
  /** @xmlAttribute */
  readonly fixed?: string;
  /** @xmlAttribute */
  readonly form?: Form;
  /** XSD 1.1. @xmlAttribute */
  readonly targetNamespace?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly inheritable?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly simpleType?: SimpleType;
}

/**
 * XSD 1.1.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface Alternative {
  /** @xmlKind */
  readonly kind: "alternative";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly test?: string;
  /** @xmlAttribute */
  readonly type?: string;
  /** @xmlAttribute */
  readonly xpathDefaultNamespace?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly typeDefinition?: LocalTypeDefinition;
}

// ---------------------------------------------------------------------------
// Groups and particles
// ---------------------------------------------------------------------------

/**
 * A named model group definition (`name`) or a group reference (`ref`).
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface Group {
  /** @xmlKind */
  readonly kind: "group";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** @xmlAttribute */
  readonly ref?: string;
  /** @xmlAttribute */
  readonly minOccurs?: number;
  /** @xmlAttribute */
  readonly maxOccurs?: MaxOccurs;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly particle?: GroupParticle;
}

/**
 * A named attribute group definition (`name`) or a reference (`ref`).
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface AttributeGroup {
  /** @xmlKind */
  readonly kind: "attributeGroup";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** @xmlAttribute */
  readonly ref?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly attributes?: readonly AttributeDeclaration[];
  readonly anyAttribute?: AnyAttribute;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface All {
  /** @xmlKind */
  readonly kind: "all";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly minOccurs?: number;
  /** @xmlAttribute */
  readonly maxOccurs?: MaxOccurs;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly particles: readonly AllParticle[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Choice {
  /** @xmlKind */
  readonly kind: "choice";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly minOccurs?: number;
  /** @xmlAttribute */
  readonly maxOccurs?: MaxOccurs;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly particles: readonly NestedParticle[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Sequence {
  /** @xmlKind */
  readonly kind: "sequence";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly minOccurs?: number;
  /** @xmlAttribute */
  readonly maxOccurs?: MaxOccurs;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly particles: readonly NestedParticle[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Any {
  /** @xmlKind */
  readonly kind: "any";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly namespace?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly notNamespace?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly notQName?: string;
  /** @xmlAttribute */
  readonly processContents?: ProcessContents;
  /** @xmlAttribute */
  readonly minOccurs?: number;
  /** @xmlAttribute */
  readonly maxOccurs?: MaxOccurs;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface AnyAttribute {
  /** @xmlKind */
  readonly kind: "anyAttribute";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly namespace?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly notNamespace?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly notQName?: string;
  /** @xmlAttribute */
  readonly processContents?: ProcessContents;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

// ---------------------------------------------------------------------------
// Complex types
// ---------------------------------------------------------------------------

/**
 * Content is either `content` (simple or complex content), or the
 * open content, particle, attributes and assertions directly.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface ComplexType {
  /** @xmlKind */
  readonly kind: "complexType";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** @xmlAttribute */
  readonly mixed?: boolean;
  /** @xmlAttribute */
  readonly abstract?: boolean;
  /** @xmlAttribute */
  readonly final?: string;
  /** @xmlAttribute */
  readonly block?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly defaultAttributesApply?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly content?: SimpleContent | ComplexContent;
  /** XSD 1.1. */
  readonly openContent?: OpenContent;
  readonly particle?: TypeDefParticle;
  readonly attributes?: readonly AttributeDeclaration[];
  readonly anyAttribute?: AnyAttribute;
  /**
   * XSD 1.1.
   * @xmlElement assert
   */
  readonly asserts?: readonly Assert[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface SimpleContent {
  /** @xmlKind */
  readonly kind: "simpleContent";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly derivation: SimpleContentDerivation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface ComplexContent {
  /** @xmlKind */
  readonly kind: "complexContent";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly mixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly derivation: ComplexContentDerivation;
}

/**
 * `<restriction>` inside `<simpleContent>`.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface SimpleContentRestriction {
  /** @xmlKind */
  readonly kind: "restriction";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly base: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly simpleType?: SimpleType;
  readonly facets?: readonly Facet[];
  readonly attributes?: readonly AttributeDeclaration[];
  readonly anyAttribute?: AnyAttribute;
  /**
   * XSD 1.1.
   * @xmlElement assert
   */
  readonly asserts?: readonly Assert[];
}

/**
 * `<extension>` inside `<simpleContent>`.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface SimpleContentExtension {
  /** @xmlKind */
  readonly kind: "extension";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly base: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly attributes?: readonly AttributeDeclaration[];
  readonly anyAttribute?: AnyAttribute;
  /**
   * XSD 1.1.
   * @xmlElement assert
   */
  readonly asserts?: readonly Assert[];
}

/**
 * `<restriction>` inside `<complexContent>`.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface ComplexContentRestriction {
  /** @xmlKind */
  readonly kind: "restriction";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly base: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  /** XSD 1.1. */
  readonly openContent?: OpenContent;
  readonly particle?: TypeDefParticle;
  readonly attributes?: readonly AttributeDeclaration[];
  readonly anyAttribute?: AnyAttribute;
  /**
   * XSD 1.1.
   * @xmlElement assert
   */
  readonly asserts?: readonly Assert[];
}

/**
 * `<extension>` inside `<complexContent>`.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface ComplexContentExtension {
  /** @xmlKind */
  readonly kind: "extension";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly base: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  /** XSD 1.1. */
  readonly openContent?: OpenContent;
  readonly particle?: TypeDefParticle;
  readonly attributes?: readonly AttributeDeclaration[];
  readonly anyAttribute?: AnyAttribute;
  /**
   * XSD 1.1.
   * @xmlElement assert
   */
  readonly asserts?: readonly Assert[];
}

/**
 * XSD 1.1 assertion on a complex type.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface Assert {
  /** @xmlKind */
  readonly kind: "assert";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly test: string;
  /** @xmlAttribute */
  readonly xpathDefaultNamespace?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

// ---------------------------------------------------------------------------
// Simple types
// ---------------------------------------------------------------------------

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface SimpleType {
  /** @xmlKind */
  readonly kind: "simpleType";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** @xmlAttribute */
  readonly final?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly derivation: SimpleDerivation;
}

/**
 * `<restriction>` inside `<simpleType>`.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface SimpleTypeRestriction {
  /** @xmlKind */
  readonly kind: "restriction";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly base?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly simpleType?: SimpleType;
  readonly facets?: readonly Facet[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface List {
  /** @xmlKind */
  readonly kind: "list";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly itemType?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly simpleType?: SimpleType;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Union {
  /** @xmlKind */
  readonly kind: "union";
  /** @xmlAttribute */
  readonly id?: string;
  /** Space-separated QNames. @xmlAttribute */
  readonly memberTypes?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  /** @xmlElement simpleType */
  readonly simpleTypes?: readonly SimpleType[];
}

// ---------------------------------------------------------------------------
// Facets
// ---------------------------------------------------------------------------

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface MinExclusive {
  /** @xmlKind */
  readonly kind: "minExclusive";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: string;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface MinInclusive {
  /** @xmlKind */
  readonly kind: "minInclusive";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: string;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface MaxExclusive {
  /** @xmlKind */
  readonly kind: "maxExclusive";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: string;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface MaxInclusive {
  /** @xmlKind */
  readonly kind: "maxInclusive";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: string;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface TotalDigits {
  /** @xmlKind */
  readonly kind: "totalDigits";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: number;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface FractionDigits {
  /** @xmlKind */
  readonly kind: "fractionDigits";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: number;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Length {
  /** @xmlKind */
  readonly kind: "length";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: number;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface MinLength {
  /** @xmlKind */
  readonly kind: "minLength";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: number;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface MaxLength {
  /** @xmlKind */
  readonly kind: "maxLength";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: number;
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Enumeration {
  /** @xmlKind */
  readonly kind: "enumeration";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface WhiteSpace {
  /** @xmlKind */
  readonly kind: "whiteSpace";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: "preserve" | "replace" | "collapse";
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Pattern {
  /** @xmlKind */
  readonly kind: "pattern";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/**
 * XSD 1.1 assertion facet on a simple type.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface Assertion {
  /** @xmlKind */
  readonly kind: "assertion";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly test: string;
  /** @xmlAttribute */
  readonly xpathDefaultNamespace?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/**
 * XSD 1.1.
 * @xmlNamespace http://www.w3.org/2001/XMLSchema xs
 */
export interface ExplicitTimezone {
  /** @xmlKind */
  readonly kind: "explicitTimezone";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly value: "optional" | "required" | "prohibited";
  /** @xmlAttribute */
  readonly fixed?: boolean;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

// ---------------------------------------------------------------------------
// Identity constraints
// ---------------------------------------------------------------------------

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Unique {
  /** @xmlKind */
  readonly kind: "unique";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly ref?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly selector?: Selector;
  /** @xmlElement field */
  readonly fields?: readonly Field[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Key {
  /** @xmlKind */
  readonly kind: "key";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly ref?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly selector?: Selector;
  /** @xmlElement field */
  readonly fields?: readonly Field[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Keyref {
  /** @xmlKind */
  readonly kind: "keyref";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly name?: string;
  /** XSD 1.1. @xmlAttribute */
  readonly ref?: string;
  /** @xmlAttribute */
  readonly refer?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
  readonly selector?: Selector;
  /** @xmlElement field */
  readonly fields?: readonly Field[];
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Selector {
  /** @xmlKind */
  readonly kind: "selector";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly xpath: string;
  /** XSD 1.1. @xmlAttribute */
  readonly xpathDefaultNamespace?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

/** @xmlNamespace http://www.w3.org/2001/XMLSchema xs */
export interface Field {
  /** @xmlKind */
  readonly kind: "field";
  /** @xmlAttribute */
  readonly id?: string;
  /** @xmlAttribute */
  readonly xpath: string;
  /** XSD 1.1. @xmlAttribute */
  readonly xpathDefaultNamespace?: string;
  /** @xmlAnyAttribute */
  readonly otherAttributes?: Readonly<Record<string, string>>;
  readonly annotation?: Annotation;
}

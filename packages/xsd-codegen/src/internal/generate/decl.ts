/** The declarations and properties the generator builds before printing them. */

import type { ComplexType, Element, SchemaDocument } from "@xmlez/xsd";
import type { SimpleInfo } from "../simple.js";
import type { Occurs } from "./occurs.js";
import type { OrderedContent } from "./ordered-parts.js";

type PropTag = "kind" | "type" | "nil" | "attribute" | "text" | "element" | "any" | "anyAttribute";

/** Print order of property kinds. Elements and wildcards keep the order they are read in. */
export const TAG_ORDER: Readonly<Record<PropTag, number>> = {
  kind: 0,
  type: 1,
  nil: 1,
  attribute: 2,
  text: 3,
  element: 4,
  any: 4,
  anyAttribute: 5,
};

/** An element in a union, with the types for it. */
export interface UnionMember {
  /** A type for each `xsi:type` the element can have. */
  readonly types: readonly string[];
  /** The start of the names of its types. */
  readonly name: string;
  readonly nillable: boolean;
  /** The type for the element with `xsi:nil`, when it is nillable. */
  readonly nilType?: string;
  readonly namespace: string | undefined;
  /** The member's element name. */
  readonly xmlName: string;
  /** The value of the member's `kind` property. */
  readonly kind: string;
}

export interface Prop {
  name: string;
  readonly tag: PropTag;
  /** The XML name, for attributes and (non-union) elements, and the element's name for a kind. */
  readonly xmlName?: string;
  type: string;
  optional: boolean;
  array: boolean;
  /** The namespace of an element. */
  readonly namespace?: string | undefined;
  /** For a union of elements. */
  members?: UnionMember[];
  /** For mixed content: text items are strings. */
  readonly text?: boolean;
  /** An element that can be nil (`xsi:nil`): its value, or each item of an array, can be `null`. */
  nillable?: boolean;
  /** The type for the element with `xsi:nil`, in place of `null`. */
  nilType?: string | undefined;
  /** A reference to an abstract head, whose group other schemas can add members to. */
  readonly openGroup?: boolean;
  /** An element whose text is a space-separated list. */
  tokens?: boolean;
  readonly doc?: string | undefined;
  /** `@xsd*` tags, with `roundTrip`. */
  xsd?: readonly string[] | undefined;
  /** The simple type of an attribute's, text's or element's value. */
  simple?: SimpleValue | undefined;
  /** The `default` and `fixed` values the schema gives it. */
  readonly defaultValue?: string | undefined;
  readonly fixedValue?: string | undefined;
  /** How often an element occurs. */
  occurs?: Occurs | undefined;
  /** The property that this one is a copy of, where a type is written without the one it extends. */
  copyOf?: Prop | undefined;
  /** The JSON of `@xmlDefault`, for the option `xmlDefaults`. */
  xmlDefault?: string;
}

/** The complex type that a declaration's properties were read from. */
export interface Source {
  readonly node: ComplexType;
  readonly context: Context;
  /** With `ordered`: which of its elements are in arrays. */
  readonly ordered?: OrderedContent | undefined;
}

export interface ObjectDecl {
  readonly form: "object";
  readonly name: string;
  readonly order: number;
  readonly seq: number;
  doc?: string | undefined;
  root?: string;
  namespace?: string | undefined;
  extends?: string;
  props: Prop[];
  source?: Source;
  /** `@xsd*` tags, with `roundTrip`. */
  xsd?: readonly string[];
  /** Those of them that describe `source`, made again when the properties change. */
  contentXsd?: () => readonly string[];
}

export interface AliasDecl {
  readonly form: "alias";
  readonly name: string;
  readonly order: number;
  readonly seq: number;
  doc?: string | undefined;
  type: string;
  /** JSON Schema tags for the simple type's facets. */
  schema?: readonly string[];
  /** `@xsd*` tags, with `roundTrip`. */
  xsd?: readonly string[];
}

export type Decl = ObjectDecl | AliasDecl;

export interface Context {
  readonly document: SchemaDocument;
  /** Describes the component in diagnostics, e.g. `complexType "Book"`. */
  readonly label: string;
  /** Prefix for names of anonymous types. */
  readonly owner: string;
  readonly order: number;
  /** With `ordered`: the arrays that elements of the type's content are in. */
  readonly ordered?: ReadonlyMap<Element, OrderedArray> | undefined;
}

/** An array that keeps the order of the elements in it, for the option `ordered`. */
export interface OrderedArray {
  readonly nodes: readonly { readonly node: Element; readonly context: Context }[];
  readonly optional: boolean;
  /** Whether the type has the property already. */
  isAdded: boolean;
}

export const ANY_TYPE = "AnyType";

/**
 * Globals that generated code (these declarations, and the xml-docs parser
 * that imports them) refers to: a declaration must not shadow them.
 */
export const GLOBAL_NAMES: readonly string[] = [
  "Array",
  "BigInt",
  "Boolean",
  "Date",
  "Error",
  "Iterable",
  "JSON",
  "Map",
  "Math",
  "NonNullable",
  "Number",
  "Object",
  "Partial",
  "Promise",
  "Readonly",
  "ReadonlyArray",
  "Record",
  "RegExp",
  "Set",
  "String",
  "Symbol",
];

/** A simple type a property's value has, for its JSON Schema tags. */
export interface SimpleValue {
  readonly info: SimpleInfo;
  /** A named type's alias carries its facets; an inline or built-in type's go on the property. */
  readonly named: boolean;
}

/** A TypeScript type, and the simple type it stands for, if any. */
export interface Typed {
  readonly type: string;
  readonly simple?: SimpleValue | undefined;
}

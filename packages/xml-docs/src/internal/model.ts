export type ScalarType =
  | { readonly kind: "string" }
  | { readonly kind: "number" }
  | { readonly kind: "boolean" }
  /** String literals, optionally also accepting any number (`number | "unbounded"`). */
  | { readonly kind: "enum"; readonly values: readonly string[]; readonly allowNumber: boolean };

export type ValueType = ScalarType | { readonly kind: "object"; readonly name: string };

interface FieldBase {
  readonly property: string;
  readonly optional: boolean;
}

export interface AttributeField extends FieldBase {
  readonly kind: "attribute";
  readonly xmlName: string;
  readonly type: ScalarType;
}

export interface TextField extends FieldBase {
  readonly kind: "text";
  readonly type: ScalarType;
}

/** A child element, or repeated child elements when `repeated`. */
export interface ElementField extends FieldBase {
  readonly kind: "element";
  readonly xmlName: string;
  readonly type: ValueType;
  readonly repeated: boolean;
}

/** A wrapper element containing repeated item elements. */
export interface ListField extends FieldBase {
  readonly kind: "list";
  readonly xmlName: string;
  readonly itemName: string;
  readonly type: ValueType;
}

/** Child elements of several types in document order, discriminated by `@xmlKind`. */
export interface ChoiceField extends FieldBase {
  readonly kind: "choice";
  readonly repeated: boolean;
  /** The `@xmlKind` property shared by all members. */
  readonly discriminant: string;
  readonly members: readonly { readonly typeName: string; readonly xmlName: string }[];
}

/** A constant discriminant; its value is also the element name in unions. */
export interface KindField extends FieldBase {
  readonly kind: "kind";
  readonly value: string;
}

/** Child nodes that no other field reads, kept as raw XmlNodes. */
export interface AnyField extends FieldBase {
  readonly kind: "any";
}

/** Attributes that no other field reads. */
export interface AnyAttributeField extends FieldBase {
  readonly kind: "anyAttribute";
}

export type FieldModel =
  | AttributeField
  | TextField
  | ElementField
  | ListField
  | ChoiceField
  | KindField
  | AnyField
  | AnyAttributeField;

export interface Namespace {
  readonly uri: string;
  readonly prefix: string;
}

export interface TypeModel {
  readonly name: string;
  readonly fileName: string;
  /** Namespace of the element names this type's fields (and its root) write. */
  readonly namespace: Namespace | undefined;
  readonly fields: readonly FieldModel[];
}

export interface DocumentModel {
  readonly types: readonly TypeModel[];
  /** Root type name → root element name. */
  readonly roots: ReadonlyMap<string, string>;
}

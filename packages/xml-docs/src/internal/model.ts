export type ScalarType =
  | { readonly kind: "string" }
  | { readonly kind: "number" }
  | { readonly kind: "boolean" }
  /** String literals, optionally also accepting any number (`number | "unbounded"`). */
  | { readonly kind: "enum"; readonly values: readonly string[]; readonly allowNumber: boolean }
  /** A whitespace-separated list of values, such as `"1 2 3"` (XSD's list types). */
  | { readonly kind: "tokens"; readonly item: ScalarType };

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
  /** The element's namespace. */
  readonly namespace: Namespace | undefined;
  readonly type: ValueType;
  readonly repeated: boolean;
}

/** A wrapper element containing repeated item elements. */
export interface ListField extends FieldBase {
  readonly kind: "list";
  readonly xmlName: string;
  /** The namespace of the wrapper and item elements. */
  readonly namespace: Namespace | undefined;
  readonly itemName: string;
  readonly type: ValueType;
}

/** Child elements of several types in document order, discriminated by `@xmlKind`. */
export interface ChoiceField extends FieldBase {
  readonly kind: "choice";
  readonly repeated: boolean;
  /** The `@xmlKind` property shared by all members. */
  readonly discriminant: string;
  /** Mixed content: text nodes are items too, as strings (`(string | A | B)[]`). */
  readonly text: boolean;
  readonly members: readonly ChoiceMember[];
}

export interface ChoiceMember {
  readonly typeName: string;
  readonly xmlName: string;
  readonly namespace: Namespace | undefined;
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
  /**
   * The type's `@xmlNamespace`: the namespace of its root element, of the
   * elements it declares, and of its element in unions.
   */
  readonly namespace: Namespace | undefined;
  readonly fields: readonly FieldModel[];
}

export interface DocumentModel {
  readonly types: readonly TypeModel[];
  /** Root type name → root element name. */
  readonly roots: ReadonlyMap<string, string>;
}

export interface QualifiedName {
  readonly local: string;
  readonly namespace: Namespace | undefined;
}

/** Element names a field reads, used to detect duplicates. */
export function elementNamesOf(field: FieldModel): readonly QualifiedName[] {
  switch (field.kind) {
    case "element":
    case "list":
      return [{ local: field.xmlName, namespace: field.namespace }];
    case "choice":
      return field.members.map((member) => ({
        local: member.xmlName,
        namespace: member.namespace,
      }));
    default:
      return [];
  }
}

export function clark({ local, namespace }: QualifiedName): string {
  return namespace === undefined ? local : `{${namespace.uri}}${local}`;
}

/** Every namespace a type writes: its own and its elements'. */
export function namespacesOf(type: TypeModel): readonly Namespace[] {
  const all = [
    type.namespace,
    ...type.fields.flatMap((field) => elementNamesOf(field).map((name) => name.namespace)),
  ];
  return all.filter((namespace) => namespace !== undefined);
}

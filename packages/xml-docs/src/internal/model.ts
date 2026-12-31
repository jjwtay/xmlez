/** The type of a value read from text: an attribute, text content, or a simple element. */
export type ScalarType =
  /** With `decimal` (`@xmlDecimal`), a decimal with the digits it is written with. */
  | { readonly kind: "string"; readonly decimal?: true }
  /** With `integer` (`@xmlInteger`), an integer that `number` would change is an error. */
  | { readonly kind: "number"; readonly integer?: true }
  /** An integer of any size. */
  | { readonly kind: "bigint" }
  | { readonly kind: "boolean" }
  /**
   * String literals, optionally also accepting any number (`number | "unbounded"`),
   * with `integer` as for a number, or any `bigint`.
   */
  | {
      readonly kind: "enum";
      readonly values: readonly string[];
      readonly allowNumber: boolean;
      readonly integer?: true;
      readonly allowBigint?: true;
    }
  /** A whitespace-separated list of values, such as `"1 2 3"` (XSD's list types). */
  | { readonly kind: "tokens"; readonly item: ScalarType };

/** The type of an element's value: a scalar, or an object type by name. */
export type ValueType = ScalarType | { readonly kind: "object"; readonly name: string };

/** A JSDoc tag that is not an `@xml*` tag, kept for other tools (such as `@xsd*` tags). */
export interface Annotation {
  readonly name: string;
  readonly text: string;
}

interface FieldBase {
  readonly property: string;
  readonly optional: boolean;
  /** The type whose declaration declares the property, which may be a base type. */
  readonly declaredBy: string;
  /** The type alias the property's type (or its array's item type) refers to, if any. */
  readonly alias: string | undefined;
  readonly doc: string | undefined;
  readonly annotations: readonly Annotation[];
}

/** An attribute (`@xmlAttribute`). */
export interface AttributeField extends FieldBase {
  readonly kind: "attribute";
  readonly xmlName: string;
  /** Set only by the property's own `@xmlNamespace`: attributes are not in their type's namespace. */
  readonly namespace: Namespace | undefined;
  readonly type: ScalarType;
  /** The JSON of `@xmlDefault`: what to fill in for a value that is missing or cannot be read. */
  readonly xmlDefault?: string;
}

/** The element's text content (`@xmlText`). */
export interface TextField extends FieldBase {
  readonly kind: "text";
  readonly type: ScalarType;
}

/** A child element, or repeated child elements when `repeated`. */
export interface ElementField extends FieldBase {
  readonly kind: "element";
  /** The JSON of `@xmlDefault`: what to fill in for a value that is missing or cannot be read. */
  readonly xmlDefault?: string;
  /** `@xmlOpenGroup`: other schemas can add members, for the `unknownMembers` read option. */
  readonly openGroup?: true;
  readonly xmlName: string;
  /** The element's namespace. */
  readonly namespace: Namespace | undefined;
  readonly type: ValueType;
  readonly repeated: boolean;
  /** The type allows `null`: an element with `xsi:nil="true"`, or each item when `repeated`. */
  readonly nillable: boolean;
  /** The type for the element with `xsi:nil="true"`, in place of `null`. */
  readonly nil?: NilMember | undefined;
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
  /** `@xmlOpenGroup`: other schemas can add members, for the `unknownMembers` read option. */
  readonly openGroup?: true;
  readonly repeated: boolean;
  /** The `@xmlKind` property shared by all members. */
  readonly discriminant: string;
  /** Mixed content: text nodes are items too, as strings (`(string | A | B)[]`). */
  readonly text: boolean;
  readonly members: readonly ChoiceMember[];
  /** As for an {@link ElementField}, only when the members are one type and its `@xmlNil` type. */
  readonly xmlDefault?: string;
}

/** A member type of a {@link ChoiceField}, with the element it is read from. */
export interface ChoiceMember {
  readonly typeName: string;
  /** The value of the member's `@xmlKind` property. Only members for the same element share it. */
  readonly kind: string;
  /** The element's local name: the name the `@xmlKind` tag gives, or else the kind. */
  readonly xmlName: string;
  readonly namespace: Namespace | undefined;
  /** The member's `@xmlType`, which tells it apart from other members for the same element. */
  readonly xsiType: ChoiceMemberType | undefined;
  /** The `@xmlNil` property of a member that stands for the element with `xsi:nil="true"`. */
  readonly nil: string | undefined;
}

/** The `@xmlType` of a {@link ChoiceMember}. */
export interface ChoiceMemberType {
  readonly property: string;
  readonly value: string;
  readonly namespace: Namespace | undefined;
  /** The member is read when there is no `xsi:type`. */
  readonly optional: boolean;
}

/** The member of a union that stands for its one element with `xsi:nil="true"`. */
export interface NilMember {
  readonly typeName: string;
  /** Its `@xmlNil` property. */
  readonly property: string;
}

/** Marks a type that stands for an element with `xsi:nil="true"`: the property is `true`. */
export interface NilField extends FieldBase {
  readonly kind: "nil";
}

/** A constant discriminant, with the name of the type's element in unions. */
export interface KindField extends FieldBase {
  readonly kind: "kind";
  readonly value: string;
  /** The element's local name: the name the `@xmlKind` tag gives, or else {@link value}. */
  readonly xmlName: string;
}

/** The type that `xsi:type` names: a string literal, in `namespace`. */
export interface TypeNameField extends FieldBase {
  readonly kind: "typeName";
  readonly value: string;
  readonly namespace: Namespace | undefined;
}

/** A member type of a {@link TypedField}. */
export interface TypedMember {
  readonly typeName: string;
  /** The `@xmlType` value and namespace that select this member. */
  readonly value: string;
  readonly namespace: Namespace | undefined;
}

/** An element whose type `xsi:type` chooses among the members. */
export interface TypedField extends FieldBase {
  readonly kind: "typed";
  /** `@xmlOpenGroup`: other schemas can add members, for the `unknownMembers` read option. */
  readonly openGroup?: true;
  readonly xmlName: string;
  readonly namespace: Namespace | undefined;
  readonly repeated: boolean;
  /** The type allows `null`: an element with `xsi:nil="true"`, or each item when `repeated`. */
  readonly nillable: boolean;
  /** The type for the element with `xsi:nil="true"`, in place of `null`. */
  readonly nil?: NilMember | undefined;
  /** The `@xmlType` property shared by all members. */
  readonly discriminant: string;
  /** The member read when there is no `xsi:type`: the one whose `@xmlType` is optional. */
  readonly fallback: string | undefined;
  readonly members: readonly TypedMember[];
}

/** Child nodes that no other field reads, kept as raw XmlNodes. */
export interface AnyField extends FieldBase {
  readonly kind: "any";
}

/** Attributes that no other field reads. */
export interface AnyAttributeField extends FieldBase {
  readonly kind: "anyAttribute";
}

/** A property of a type, as read from XML; told apart by `kind`. */
export type FieldModel =
  | AttributeField
  | TextField
  | ElementField
  | ListField
  | ChoiceField
  | KindField
  | TypeNameField
  | NilField
  | TypedField
  | AnyField
  | AnyAttributeField;

/** An XML namespace, with the prefix written for it. */
export interface Namespace {
  readonly uri: string;
  readonly prefix: string;
}

/** An exported interface, class or object type alias, with its fields in order. */
export interface TypeModel {
  readonly name: string;
  readonly fileName: string;
  /**
   * The type's `@xmlNamespace`: the namespace of its root element, of the
   * elements it declares, and of its element in unions.
   */
  readonly namespace: Namespace | undefined;
  readonly fields: readonly FieldModel[];
  /** A class: readers construct it with `new Type(fields)`. */
  readonly isClass: boolean;
  /** The type it extends: `extends Base`, or the first member of `Base & { … }`. */
  readonly base: string | undefined;
  readonly doc: string | undefined;
  readonly annotations: readonly Annotation[];
}

/** An exported type alias of a scalar value, such as `type Size = number`. */
export interface AliasModel {
  readonly name: string;
  readonly fileName: string;
  readonly type: ScalarType;
  readonly doc: string | undefined;
  readonly annotations: readonly Annotation[];
}

/** Everything xml-docs read from the annotated files. */
export interface DocumentModel {
  readonly types: readonly TypeModel[];
  /** Scalar type aliases; only {@link extractModel} collects them. */
  readonly aliases: readonly AliasModel[];
  /** Root type name → root element name. */
  readonly roots: ReadonlyMap<string, string>;
}

/** `xsi:type` and `xsi:nil` live in this namespace; builds declare it as `xsi`. */
export const XSI_NAMESPACE: Namespace = {
  uri: "http://www.w3.org/2001/XMLSchema-instance",
  prefix: "xsi",
};

/** A field whose value can be filled in, with the JSON of its `@xmlDefault`. */
export type FilledField = (AttributeField | ElementField | ChoiceField) & {
  readonly xmlDefault?: string;
};

/** Whether a union is for one element: a type, and the type for the element with `xsi:nil="true"`. */
export function isForOneElement({ members, repeated, text }: ChoiceField): boolean {
  const [first, second] = members;
  return (
    !repeated &&
    !text &&
    members.length === 2 &&
    first?.xmlName === second?.xmlName &&
    first?.namespace?.uri === second?.namespace?.uri &&
    members.some((member) => member.nil !== undefined)
  );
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
    case "typed":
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
    ...type.fields.map((field) => (field.kind === "attribute" ? field.namespace : undefined)),
    ...type.fields.flatMap((field) =>
      field.kind === "typeName" ? [XSI_NAMESPACE, field.namespace] : [],
    ),
    ...type.fields.map((field) => (field.kind === "nil" ? XSI_NAMESPACE : undefined)),
    ...type.fields.flatMap((field) =>
      (field.kind === "element" || field.kind === "typed") && field.nillable ? [XSI_NAMESPACE] : [],
    ),
  ];
  return all.filter((namespace) => namespace !== undefined);
}

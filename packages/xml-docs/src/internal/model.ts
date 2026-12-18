export type ScalarType =
  | { readonly kind: "string" }
  | { readonly kind: "number" }
  | { readonly kind: "boolean" }
  | { readonly kind: "enum"; readonly values: readonly string[] };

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

export type FieldModel = AttributeField | TextField | ElementField | ListField;

export interface TypeModel {
  readonly name: string;
  readonly fileName: string;
  readonly fields: readonly FieldModel[];
}

export interface DocumentModel {
  readonly types: readonly TypeModel[];
  /** Root type name → root element name. */
  readonly roots: ReadonlyMap<string, string>;
}

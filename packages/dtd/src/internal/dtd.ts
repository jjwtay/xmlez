/** What a DTD declares, after its entities and sections are resolved. */

import type { TextPosition } from "./read/text.js";

/** How often something occurs; `""` is once. */
export type Occurs = "" | "?" | "*" | "+";

export interface ElementReference {
  readonly element: string;
  readonly occurs: Occurs;
}

export interface Group {
  /** `,` for a sequence, `|` for a choice. */
  readonly separator: "," | "|";
  readonly items: readonly Particle[];
  readonly occurs: Occurs;
}

export type Particle = ElementReference | Group;

export type ContentModel =
  | { readonly kind: "empty" | "any" }
  /** Text, with these elements in any order. */
  | { readonly kind: "mixed"; readonly elements: readonly string[] }
  | { readonly kind: "children"; readonly group: Group };

export interface ElementDeclaration {
  readonly name: string;
  readonly model: ContentModel;
  readonly documentation: string;
  readonly position: TextPosition;
}

export type AttributeType =
  /** `CDATA`, `ID` and the others that XML has. */
  { readonly name: string } | { readonly values: readonly string[] };

export interface AttributeDeclaration {
  readonly name: string;
  readonly type: AttributeType;
  readonly required: boolean;
  readonly fixed: boolean;
  /** The default or fixed value. */
  readonly value: string | undefined;
  readonly position: TextPosition;
}

export interface Dtd {
  readonly elements: ReadonlyMap<string, ElementDeclaration>;
  /** The attributes by element, also of elements that are not declared. */
  readonly attributes: ReadonlyMap<string, ReadonlyMap<string, AttributeDeclaration>>;
}

/** Writes `<complexType>` definitions. */

import type { TypeModel } from "@xmlez/xml-docs";
import type { ComplexType } from "../../model.js";
import { XSD_NAMESPACE } from "../namespace.js";
import { parseAttributes } from "../annotations.js";
import { tag, tags } from "./tags.js";
import { TYPE_KEYS } from "./keys.js";
import type { DocumentBuilder } from "./builder.js";
import { optional } from "./optional.js";
import { annotationOf } from "./annotation.js";
import { scalarReference } from "./scalars.js";
import { anyAttributeOf, attributeDeclarations, prohibitedAttributes } from "./attributes.js";
import { facetsOf } from "./facets.js";
import { inlineSimpleType } from "./simple-types.js";
import { typeNameOf } from "./type-names.js";
import { particleOf } from "./particles.js";
import type { WriterState } from "./state.js";

/** A type and those that it extends, the nearest first. */
function lineOf(state: WriterState, type: TypeModel): TypeModel[] {
  const line: TypeModel[] = [];
  let next: TypeModel | undefined = type;
  while (next !== undefined && !line.includes(next)) {
    line.push(next);
    next = next.base === undefined ? undefined : state.types.get(next.base);
  }
  return line;
}

/** Whether a type restricts its base to text of an inline simple type, as only simple content can. */
function restrictsToInlineText({ annotations }: TypeModel): boolean {
  return (
    tag(annotations, "xsdRestriction") !== undefined &&
    tags(annotations, "xsdAttributes").some((text) => {
      const attributes = parseAttributes(text);
      return typeof attributes !== "string" && attributes.has("simpleType");
    })
  );
}

/** A complex type definition for `type`, without its name. */
export function complexType(
  state: WriterState,
  type: TypeModel,
  document: DocumentBuilder,
  withDoc = true,
): ComplexType {
  const context = `type ${type.name}`;
  const attributes = state.attributesOf(type.annotations, TYPE_KEYS, context);
  const restriction = tag(type.annotations, "xsdRestriction");
  // A type that has its base type's properties itself, instead of `extends`.
  const extension = tag(type.annotations, "xsdExtension");
  const derivedFrom = restriction ?? extension;
  const base =
    derivedFrom !== undefined
      ? state.resolve(derivedFrom, context)
      : type.base === undefined || !state.types.has(type.base)
        ? undefined
        : typeNameOf(state, type.base);
  const text = type.fields.find((field) => field.kind === "text");
  const hasElements = type.fields.some((field) =>
    ["element", "list", "choice", "typed", "any"].includes(field.kind),
  );
  const content = tag(type.annotations, "xsdContent");
  const inline = attributes.get("simpleType");
  // A type that restricts mixed content to text has no property for the text, and neither have
  // the types derived from it: the inline simple type tells.
  const isSimple =
    lineOf(state, type).some(restrictsToInlineText) ||
    (text !== undefined &&
      !hasElements &&
      content === undefined &&
      attributes.get("mixed") !== "true");
  // A restriction has the particles of its base again, and its attributes only when they differ.
  const own =
    base === undefined || (restriction !== undefined && !(isSimple && type.base !== undefined))
      ? type.fields
      : type.fields.filter((field) =>
          extension === undefined
            ? field.declaredBy === type.name
            : tag(field.annotations, "xsdInherited") === undefined,
        );
  const declarations = [
    ...attributeDeclarations(state, own, document, context),
    ...prohibitedAttributes(state, type, document, context),
  ];
  const anyAttribute = anyAttributeOf(state, own, context);
  const facets = facetsOf(state, type.annotations, context);
  if (restriction === undefined || !isSimple) {
    if (facets.length > 0) {
      state.warn(`${context}: @xsdFacets needs @xsdRestriction and simple content`);
    }
    if (inline !== undefined) {
      state.warn(`${context}: simpleType= needs @xsdRestriction and simple content`);
    }
  }
  const parts = {
    ...(declarations.length === 0 ? {} : { attributes: declarations }),
    ...optional("anyAttribute", anyAttribute),
  };
  const header: ComplexType = {
    kind: "complexType",
    ...optional("mixed", attributes.has("mixed") ? attributes.get("mixed") === "true" : undefined),
    ...optional(
      "abstract",
      attributes.has("abstract") ? attributes.get("abstract") === "true" : undefined,
    ),
    ...optional("final", attributes.get("final")),
    ...optional("block", attributes.get("block")),
    ...optional("annotation", withDoc ? annotationOf(type.doc) : undefined),
  };

  if (isSimple && base !== undefined) {
    const baseName = state.write(base, document);
    return {
      ...header,
      content: {
        kind: "simpleContent",
        derivation:
          restriction === undefined
            ? { kind: "extension", base: baseName, ...parts }
            : {
                kind: "restriction",
                base: baseName,
                ...optional(
                  "simpleType",
                  inline === undefined
                    ? undefined
                    : inlineSimpleType(state, inline, document, context),
                ),
                ...(facets.length === 0 ? {} : { facets }),
                ...parts,
              },
      },
    };
  }
  if (isSimple && text !== undefined) {
    const textType = scalarReference(state, text, document, context);
    // An extension needs a named base: an inline restriction gives its own.
    const inlineBase =
      "typeDefinition" in textType &&
      textType.typeDefinition.kind === "simpleType" &&
      textType.typeDefinition.derivation.kind === "restriction"
        ? textType.typeDefinition.derivation.base
        : undefined;
    const baseText =
      "type" in textType
        ? textType.type
        : (inlineBase ?? state.write({ namespace: XSD_NAMESPACE, local: "string" }, document));
    return {
      ...header,
      content: {
        kind: "simpleContent",
        derivation: { kind: "extension", base: baseText, ...parts },
      },
    };
  }

  const mixed = own.some((field) => field.kind === "choice" && field.text);
  const particle = particleOf(state, type, own, document, content, context);
  const body = { ...(particle === undefined ? {} : { particle }), ...parts };
  const withMixed = mixed && header.mixed === undefined ? { ...header, mixed: true } : header;
  if (base !== undefined) {
    return {
      ...withMixed,
      content: {
        kind: "complexContent",
        derivation: {
          kind: restriction === undefined ? "extension" : "restriction",
          base: state.write(base, document),
          ...body,
        },
      },
    };
  }
  return { ...withMixed, ...body };
}

/** Writes `<complexType>` definitions. */

import type { TypeModel } from "@xmlez/xml-docs";
import type { ComplexType } from "../../model.js";
import { XSD_NAMESPACE } from "../namespace.js";
import { tag } from "./tags.js";
import { TYPE_KEYS } from "./keys.js";
import type { DocumentBuilder } from "./builder.js";
import { optional } from "./optional.js";
import { annotationOf } from "./annotation.js";
import { scalarReference } from "./scalars.js";
import { anyAttributeOf, attributeDeclarations } from "./attributes.js";
import { typeNameOf } from "./type-names.js";
import { particleOf } from "./particles.js";
import type { WriterState } from "./state.js";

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
  const own =
    base === undefined || restriction !== undefined
      ? type.fields
      : type.fields.filter((field) =>
          extension === undefined
            ? field.declaredBy === type.name
            : tag(field.annotations, "xsdInherited") === undefined,
        );
  const declarations = attributeDeclarations(state, own, document, context);
  const anyAttribute = anyAttributeOf(state, own, context);
  const text = type.fields.find((field) => field.kind === "text");
  const hasElements = type.fields.some((field) =>
    ["element", "list", "choice", "typed", "any"].includes(field.kind),
  );
  const content = tag(type.annotations, "xsdContent");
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

  if (
    text !== undefined &&
    !hasElements &&
    content === undefined &&
    attributes.get("mixed") !== "true"
  ) {
    if (base !== undefined) {
      const derivation = restriction === undefined ? "extension" : "restriction";
      return {
        ...header,
        content: {
          kind: "simpleContent",
          derivation: { kind: derivation, base: state.write(base, document), ...parts },
        },
      };
    }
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

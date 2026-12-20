/** References to the simple type of an attribute or a text-only element. */

import type { Annotation as TagAnnotation, FieldModel, ScalarType } from "@xmlez/xml-docs";
import type { LocalTypeDefinition } from "../../model.js";
import { lengthFacets } from "../json-schema/restriction.js";
import { readJsonTags } from "../json-schema/tags.js";
import { XSD_NAMESPACE } from "../namespace.js";
import { ATTRIBUTE_KEYS, ELEMENT_KEYS } from "./keys.js";
import type { DocumentBuilder } from "./builder.js";
import { jsonFacets, restrictionOf } from "./facets.js";
import { inlineSimpleType, simpleTypeOf, simpleTypeName } from "./simple-types.js";
import type { WriterState } from "./state.js";

export type TypeReference =
  | { readonly type: string }
  | { readonly typeDefinition: LocalTypeDefinition }
  | Record<string, never>;

/**
 * The type of a value: its alias, or a built-in type, restricted by the
 * JSON Schema tags among `annotations`.
 */
export function scalarTypeReference(
  state: WriterState,
  scalar: ScalarType,
  alias: string | undefined,
  document: DocumentBuilder,
  context: string,
  annotations: readonly TagAnnotation[] = [],
): TypeReference {
  const jsonTags = readJsonTags(annotations);
  const named = alias === undefined ? undefined : state.aliases.get(alias);
  if (named !== undefined) {
    const type = state.write(simpleTypeName(state, named), document);
    // Facets on a property of a named type restrict that type.
    const kind = named.type.kind;
    const facets =
      kind === "tokens"
        ? lengthFacets(jsonTags.minItems, jsonTags.maxItems)
        : kind === "enum"
          ? []
          : jsonFacets(state, kind, { ...jsonTags, integer: false }, context).facets;
    return facets.length === 0
      ? { type }
      : {
          typeDefinition: {
            kind: "simpleType",
            derivation: { kind: "restriction", base: type, facets },
          },
        };
  }
  if (scalar.kind === "number" || scalar.kind === "string" || scalar.kind === "boolean") {
    const { base, facets, innerPatterns } = jsonFacets(state, scalar.kind, jsonTags, context);
    const type = state.write({ namespace: XSD_NAMESPACE, local: base }, document);
    return facets.length === 0
      ? { type }
      : {
          typeDefinition: {
            kind: "simpleType",
            derivation: restrictionOf(type, facets, innerPatterns),
          },
        };
  }
  return { typeDefinition: simpleTypeOf(state, scalar, annotations, document, context) };
}

/** The type of an attribute or text field. */
export function scalarReference(
  state: WriterState,
  field: FieldModel & { kind: "attribute" | "text" },
  document: DocumentBuilder,
  context: string,
): TypeReference {
  const attributes = state.attributesOf(
    field.annotations,
    new Set([...ATTRIBUTE_KEYS, ...ELEMENT_KEYS]),
    context,
  );
  const inline = attributes.get("simpleType");
  if (inline !== undefined) {
    const simpleType = inlineSimpleType(state, inline, document, context);
    return simpleType === undefined ? {} : { typeDefinition: simpleType };
  }
  const declared = attributes.get("type");
  if (declared !== undefined) {
    return declared === "" ? {} : { type: state.rewrite(declared, document, context) };
  }
  return scalarTypeReference(state, field.type, field.alias, document, context, field.annotations);
}

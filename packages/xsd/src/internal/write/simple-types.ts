/** Writes simple types: restrictions, lists and unions, named or inline. */

import type { AliasModel, Annotation as TagAnnotation, ScalarType } from "@xmlez/xml-docs";
import type { Facet, SimpleType } from "../../model.js";
import { lengthFacets } from "../json-schema/restriction.js";
import { readJsonTags } from "../json-schema/tags.js";
import { XSD_NAMESPACE } from "../namespace.js";
import { tag, tags } from "./tags.js";
import type { QName } from "./names.js";
import type { DocumentBuilder } from "./builder.js";
import { optional } from "./optional.js";
import { annotationOf } from "./annotation.js";
import { facetsOf, hasIntegers, isPlain, itemCounts, jsonFacets, restrictionOf } from "./facets.js";
import type { WriterState } from "./state.js";

/** The built-in type for the numbers of a scalar. */
function numberType(scalar: ScalarType): string {
  return hasIntegers(scalar) ? "integer" : "double";
}

/** The built-in type for a plain scalar, or `undefined` when it needs a simple type of its own. */
function builtinOf(scalar: ScalarType): string | undefined {
  switch (scalar.kind) {
    case "string":
      return scalar.decimal === true ? "decimal" : "string";
    case "number":
    case "bigint":
      return numberType(scalar);
    case "boolean":
      return "boolean";
    default:
      return undefined;
  }
}

export function simpleTypeName(state: WriterState, alias: AliasModel): QName {
  const tagged = tag(alias.annotations, "xsdSimpleType");
  return tagged === undefined
    ? { namespace: state.mainNamespace, local: alias.name }
    : state.resolve(tagged, `type ${alias.name}`);
}

/** A simple type written inline from an `@xsdAnonymous` alias. */
export function inlineSimpleType(
  state: WriterState,
  aliasName: string,
  document: DocumentBuilder,
  context: string,
): SimpleType | undefined {
  const alias = state.aliases.get(aliasName);
  if (alias === undefined) {
    state.warn(`${context}: simple type "${aliasName}" is not an exported type alias`);
    return undefined;
  }
  return {
    ...simpleTypeOf(state, alias.type, alias.annotations, document, `type ${alias.name}`),
    ...optional("annotation", annotationOf(alias.doc)),
  };
}

export function simpleTypeOf(
  state: WriterState,
  scalar: ScalarType,
  annotations: readonly TagAnnotation[],
  document: DocumentBuilder,
  context: string,
): SimpleType {
  const list = tag(annotations, "xsdList");
  const listItem = tag(annotations, "xsdListItem");
  if (list !== undefined || listItem !== undefined || scalar.kind === "tokens") {
    const inlineItem =
      listItem === undefined ? undefined : inlineSimpleType(state, listItem, document, context);
    const itemType =
      listItem !== undefined
        ? optional("simpleType", inlineItem)
        : list !== undefined
          ? { itemType: state.rewrite(list, document, context) }
          : scalar.kind === "tokens"
            ? listItemType(state, scalar.item, document, context)
            : {};
    const listType: SimpleType = {
      kind: "simpleType",
      derivation: { kind: "list", ...itemType },
    };
    // A list's `@minItems` and `@maxItems` restrict its length.
    // Unless @xsdList describes the list, `@minItems` and `@maxItems` restrict its length.
    const lengths =
      list === undefined && listItem === undefined ? lengthFacets(...itemCounts(annotations)) : [];
    return lengths.length === 0
      ? listType
      : {
          kind: "simpleType",
          derivation: { kind: "restriction", simpleType: listType, facets: lengths },
        };
  }
  const union = tag(annotations, "xsdUnion");
  const unionMembers = tags(annotations, "xsdUnionMember");
  if (union !== undefined || unionMembers.length > 0) {
    const memberTypes = (union ?? "")
      .split(/\s+/)
      .filter((member) => member !== "")
      .map((member) => state.rewrite(member, document, context))
      .join(" ");
    const simpleTypes = unionMembers.flatMap(
      (member) => inlineSimpleType(state, member.trim(), document, context) ?? [],
    );
    return {
      kind: "simpleType",
      derivation: {
        kind: "union",
        ...(memberTypes === "" ? {} : { memberTypes }),
        ...(simpleTypes.length === 0 ? {} : { simpleTypes }),
      },
    };
  }
  if (
    scalar.kind === "enum" &&
    (scalar.allowNumber || scalar.allowBigint === true) &&
    tag(annotations, "xsdRestriction") === undefined
  ) {
    return {
      kind: "simpleType",
      derivation: {
        kind: "union",
        memberTypes: state.write({ namespace: XSD_NAMESPACE, local: numberType(scalar) }, document),
        simpleTypes: [
          simpleTypeOf(
            state,
            { kind: "enum", values: scalar.values, allowNumber: false },
            [],
            document,
            context,
          ),
        ],
      },
    };
  }
  const restriction = tag(annotations, "xsdRestriction");
  // JSON Schema tags say what @xsdRestriction and @xsdFacets would.
  const json =
    isPlain(scalar) && restriction === undefined && tags(annotations, "xsdFacets").length === 0
      ? jsonFacets(state, scalar, readJsonTags(annotations), context)
      : undefined;
  const base =
    restriction !== undefined
      ? state.rewrite(restriction, document, context)
      : state.write(
          { namespace: XSD_NAMESPACE, local: json?.base ?? builtinOf(scalar) ?? "string" },
          document,
        );
  const facets: Facet[] = [
    ...(json?.facets ?? []),
    ...(scalar.kind === "enum" &&
    (restriction === undefined || tag(annotations, "xsdEnumeration") !== undefined)
      ? scalar.values.map((value): Facet => ({ kind: "enumeration", value }))
      : []),
    ...facetsOf(state, annotations, context),
  ];
  if (json !== undefined && json.innerPatterns.length > 0) {
    return { kind: "simpleType", derivation: restrictionOf(base, facets, json.innerPatterns) };
  }
  return {
    kind: "simpleType",
    derivation: { kind: "restriction", base, ...(facets.length === 0 ? {} : { facets }) },
  };
}

function listItemType(
  state: WriterState,
  item: ScalarType,
  document: DocumentBuilder,
  context: string,
): { itemType: string } | { simpleType: SimpleType } {
  const builtin = builtinOf(item);
  return builtin === undefined
    ? { simpleType: simpleTypeOf(state, item, [], document, context) }
    : { itemType: state.write({ namespace: XSD_NAMESPACE, local: builtin }, document) };
}

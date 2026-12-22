/** Unions of element types, told apart by `@xmlKind`. */

import type { Node } from "typescript/ast";
import type { Type } from "typescript/sync";
import type { ChoiceField, ChoiceMember, Namespace } from "../model.js";
import { isStringLiteral } from "./scalars.js";
import type { FieldCommon } from "./field-common.js";
import { xmlTags } from "./jsdoc.js";
import { tagText } from "./tag-names.js";
import { typeNamespaceOf } from "./namespaces.js";
import { lastDeclared, requireNamedType } from "./declarations.js";
import type { Extraction } from "./state.js";

interface Kind {
  readonly property: string;
  readonly value: string;
  /** The element name: the tag's text, or else the value. */
  readonly xmlName: string;
}

/** The `@xmlKind` property of an object type, if it has one. */
function kindOf(state: Extraction, type: Type): Kind | undefined {
  for (const property of state.checker.getPropertiesOfType(type)) {
    const tag = xmlTags(state, lastDeclared(state, property)).find(
      (candidate) => candidate.name === "xmlKind",
    );
    if (tag !== undefined) {
      const propertyType = state.checker.getTypeOfSymbol(property);
      return isStringLiteral(propertyType)
        ? {
            property: property.name,
            value: propertyType.value,
            xmlName: tagText(tag) || propertyType.value,
          }
        : undefined;
    }
  }
  return undefined;
}

export function choiceOf(
  state: Extraction,
  members: readonly Type[],
  base: FieldCommon,
  repeated: boolean,
  text: boolean,
  namespace: Namespace | undefined,
  node: Node,
): ChoiceField | undefined {
  const resolved: ChoiceMember[] = [];
  let discriminant: string | undefined;
  for (const member of members) {
    const kind = kindOf(state, member);
    if (kind === undefined) {
      state.report(node, "Every member of a union must have an @xmlKind property");
      return undefined;
    }
    if (discriminant !== undefined && discriminant !== kind.property) {
      state.report(node, "Union members must use the same @xmlKind property");
      return undefined;
    }
    discriminant = kind.property;
    const memberSymbol = member.getAliasSymbol() ?? member.getSymbol();
    const memberNamespace =
      (memberSymbol === undefined ? undefined : typeNamespaceOf(state, memberSymbol)) ?? namespace;
    // The kind chooses the writer, and the element chooses the reader.
    if (resolved.some((entry) => entry.kind === kind.value)) {
      state.report(node, `Union members share the @xmlKind "${kind.value}"`);
      return undefined;
    }
    if (
      resolved.some(
        (entry) => entry.xmlName === kind.xmlName && entry.namespace?.uri === memberNamespace?.uri,
      )
    ) {
      state.report(node, `Union members share the element name "${kind.xmlName}"`);
      return undefined;
    }
    const typeName = requireNamedType(state, member, node);
    if (typeName === undefined) {
      return undefined;
    }
    resolved.push({
      typeName,
      kind: kind.value,
      xmlName: kind.xmlName,
      namespace: memberNamespace,
    });
  }
  return discriminant === undefined
    ? undefined
    : { ...base, kind: "choice", repeated, text, discriminant, members: resolved };
}

/** Unions of element types, told apart by `@xmlKind`. */

import type { Node } from "typescript/ast";
import type { Type } from "typescript/sync";
import type { ChoiceField, ChoiceMember, Namespace } from "../model.js";
import { isStringLiteral } from "./scalars.js";
import type { FieldCommon } from "./field-common.js";
import { xmlTags } from "./jsdoc.js";
import { typeNamespaceOf } from "./namespaces.js";
import { requireNamedType } from "./declarations.js";
import type { Extraction } from "./state.js";

/** The `@xmlKind` property of an object type, if it has one. */
function kindOf(
  state: Extraction,
  type: Type,
): { readonly property: string; readonly value: string } | undefined {
  for (const property of state.checker.getPropertiesOfType(type)) {
    if (xmlTags(state, property).some((tag) => tag.name === "xmlKind")) {
      const propertyType = state.checker.getTypeOfSymbol(property);
      return isStringLiteral(propertyType)
        ? { property: property.name, value: propertyType.value }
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
    if (
      resolved.some(
        (entry) => entry.xmlName === kind.value && entry.namespace?.uri === memberNamespace?.uri,
      )
    ) {
      state.report(node, `Union members share the @xmlKind "${kind.value}"`);
      return undefined;
    }
    const typeName = requireNamedType(state, member, node);
    if (typeName === undefined) {
      return undefined;
    }
    resolved.push({ typeName, xmlName: kind.value, namespace: memberNamespace });
  }
  return discriminant === undefined
    ? undefined
    : { ...base, kind: "choice", repeated, text, discriminant, members: resolved };
}

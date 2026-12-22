/** Unions of types told apart by `xsi:type`, with `@xmlType`. */

import type { Node } from "typescript/ast";
import { SymbolFlags, type Type } from "typescript/sync";
import type { Namespace, TypedField, TypedMember } from "../model.js";
import { tagText } from "./tag-names.js";
import { isStringLiteral, isUnion } from "./scalars.js";
import type { FieldCommon } from "./field-common.js";
import { xmlTags } from "./jsdoc.js";
import { typeNamespaceOf } from "./namespaces.js";
import { declarationOf, declaringTypeOf, lastDeclared, requireNamedType } from "./declarations.js";
import type { Extraction } from "./state.js";

/** A type's `@xmlType` property, its value and namespace, without diagnostics. */
export function typeNameOf(
  state: Extraction,
  type: Type,
):
  | {
      readonly property: string;
      readonly value: string;
      readonly optional: boolean;
      readonly namespace: Namespace | undefined;
    }
  | undefined {
  for (const property of state.checker.getPropertiesOfType(type)) {
    const own = lastDeclared(state, property);
    const tag = xmlTags(state, own).find((candidate) => candidate.name === "xmlType");
    if (tag === undefined) {
      continue;
    }
    const declared = state.checker.getTypeOfSymbol(property);
    const literal = isUnion(declared) ? state.checker.getNonNullableType(declared) : declared;
    if (!isStringLiteral(literal)) {
      return undefined;
    }
    const parts = tagText(tag).split(/\s+/);
    const [uri, prefix] = parts;
    const declaration = declarationOf(state, own);
    const declaring = declaration === undefined ? undefined : declaringTypeOf(state, declaration);
    return {
      property: property.name,
      value: literal.value,
      optional: (property.flags & SymbolFlags.Optional) !== 0,
      namespace:
        parts.length === 2 && uri !== undefined && prefix !== undefined
          ? { uri, prefix }
          : declaring === undefined
            ? undefined
            : typeNamespaceOf(state, declaring),
    };
  }
  return undefined;
}

export function typedOf(
  state: Extraction,
  members: readonly Type[],
  base: FieldCommon,
  repeated: boolean,
  nillable: boolean,
  xmlName: string,
  namespace: Namespace | undefined,
  node: Node,
): TypedField | undefined {
  const resolved: TypedMember[] = [];
  let discriminant: string | undefined;
  let fallback: string | undefined;
  for (const member of members) {
    const typeName = typeNameOf(state, member);
    if (typeName === undefined) {
      return undefined;
    }
    if (discriminant !== undefined && discriminant !== typeName.property) {
      state.report(node, "Union members must use the same @xmlType property");
      return undefined;
    }
    discriminant = typeName.property;
    if (
      resolved.some(
        (entry) =>
          entry.value === typeName.value && entry.namespace?.uri === typeName.namespace?.uri,
      )
    ) {
      state.report(node, `Union members share the @xmlType "${typeName.value}"`);
      return undefined;
    }
    const name = requireNamedType(state, member, node);
    if (name === undefined) {
      return undefined;
    }
    if (typeName.optional) {
      if (fallback !== undefined) {
        state.report(
          node,
          "Only one member of an @xmlType union may have an optional @xmlType property",
        );
        return undefined;
      }
      fallback = name;
    }
    resolved.push({ typeName: name, value: typeName.value, namespace: typeName.namespace });
  }
  return discriminant === undefined
    ? undefined
    : {
        ...base,
        kind: "typed",
        xmlName,
        namespace,
        repeated,
        nillable,
        discriminant,
        fallback,
        members: resolved,
      };
}

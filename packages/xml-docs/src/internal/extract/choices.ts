/** Unions of element types, told apart by `@xmlKind`, and by `@xmlType` and `@xmlNil` for one element. */

import type { Node } from "typescript/ast";
import type { Type } from "typescript/sync";
import type { ChoiceField, ChoiceMember, Namespace } from "../model.js";
import { isStringLiteral } from "./scalars.js";
import type { FieldCommon } from "./field-common.js";
import { typeNameOf } from "./xsi-types.js";
import { xmlTags } from "./jsdoc.js";
import { reportIgnoredTagsIn } from "./ignored-tags.js";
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

/** The name of the `@xmlNil` property of an object type, if it has one. */
export function nilOf(state: Extraction, type: Type): string | undefined {
  return state.checker
    .getPropertiesOfType(type)
    .find((property) =>
      xmlTags(state, lastDeclared(state, property)).some((tag) => tag.name === "xmlNil"),
    )?.name;
}

/** Whether every type has an `@xmlKind` property. */
export function haveKinds(state: Extraction, types: readonly Type[]): boolean {
  return types.every((type) => kindOf(state, type) !== undefined);
}

function isSameElement(a: ChoiceMember, b: ChoiceMember): boolean {
  return a.xmlName === b.xmlName && a.namespace?.uri === b.namespace?.uri;
}

/** Why two members of a union cannot be told apart, or `undefined` when they can. */
function clashOf(a: ChoiceMember, b: ChoiceMember): string | undefined {
  if (a.kind !== b.kind) {
    // The kind chooses the writer, and the element chooses the reader.
    return isSameElement(a, b) ? `Union members share the element name "${b.xmlName}"` : undefined;
  }
  // One element can have a nil member, and others with an @xmlType each.
  if (isSameElement(a, b) && (a.nil === undefined) !== (b.nil === undefined)) {
    return undefined;
  }
  const [first, second] = [a.xsiType, b.xsiType];
  if (!isSameElement(a, b) || a.nil !== undefined || first === undefined || second === undefined) {
    return `Union members share the @xmlKind "${b.kind}"`;
  }
  if (first.property !== second.property) {
    return "Union members must use the same @xmlType property";
  }
  if (first.value === second.value && first.namespace?.uri === second.namespace?.uri) {
    return `Union members share the @xmlType "${second.value}"`;
  }
  return first.optional && second.optional
    ? "Only one member of an @xmlType union may have an optional @xmlType property"
    : undefined;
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
  // Without its tag, a member would get an error that hides the cause.
  if (reportIgnoredTagsIn(state, members)) {
    return undefined;
  }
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
    const typeName = requireNamedType(state, member, node);
    if (typeName === undefined) {
      return undefined;
    }
    const entry: ChoiceMember = {
      typeName,
      kind: kind.value,
      xmlName: kind.xmlName,
      namespace: memberNamespace,
      xsiType: typeNameOf(state, member),
      nil: nilOf(state, member),
    };
    const clash = resolved
      .map((other) => clashOf(other, entry))
      .find((message) => message !== undefined);
    if (clash !== undefined) {
      state.report(node, clash);
      return undefined;
    }
    resolved.push(entry);
  }
  return discriminant === undefined
    ? undefined
    : { ...base, kind: "choice", repeated, text, discriminant, members: resolved };
}

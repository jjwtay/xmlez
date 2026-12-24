/** Turns a property and its tags into a field model. */

import type { Node } from "typescript/ast";
import { type Symbol as TsSymbol, SymbolFlags, type Type, TypeFlags } from "typescript/sync";
import type { FieldModel, Namespace } from "../model.js";
import { KIND_TAGS, PROPERTY_TAGS, tagText } from "./tag-names.js";
import { isObject, isStringLiteral, isUnion, scalarOf, tokensOf, typeNodeOf } from "./scalars.js";
import { validName } from "./xml-names.js";
import { reportIgnoredPropertyTags } from "./ignored-tags.js";
import { annotationsOf, docOf, xmlTags } from "./jsdoc.js";
import { parseNamespace, typeNamespaceOf } from "./namespaces.js";
import { declarationOf, declaringTypeOf, lastDeclared } from "./declarations.js";
import { literalsInSourceOrder } from "./literals.js";
import { arrayElementOf, isStringRecord, isXmlNodeArray } from "./arrays.js";
import { valueTypeOf } from "./value-types.js";
import { inSourceOrder } from "./union-order.js";
import { choiceOf, haveKinds, nilOf } from "./choices.js";
import { typeNameOf, typedOf } from "./xsi-types.js";
import { aliasOfProperty } from "./aliases.js";
import { NIL_REQUIREMENT, allowsNull, withoutNull } from "./nil.js";
import { nilMemberOf, splitNil } from "./nil-members.js";
import type { Extraction } from "./state.js";

const SCALAR_REQUIREMENT = "requires a string, number, boolean or string literal union value";

const TOKENS_REQUIREMENT =
  "@xmlTokens requires an array of string, number, boolean or string literal values";

/** Whether a type is the literal `true`. */
function isTrue(state: Extraction, type: Type): boolean {
  return (
    (type.flags & TypeFlags.BooleanLiteral) !== 0 && state.checker.typeToString(type) === "true"
  );
}

export function fieldOf(
  state: Extraction,
  property: TsSymbol,
  fallback: Node,
  readingNamespace: Namespace | undefined,
  ownerName: string,
): FieldModel | undefined {
  const own = lastDeclared(state, property);
  const node: Node = declarationOf(state, own) ?? fallback;
  if (reportIgnoredPropertyTags(state, node)) {
    return undefined;
  }
  const tags = xmlTags(state, own);
  const unknown = tags.find((tag) => !PROPERTY_TAGS.has(tag.name));
  if (unknown !== undefined) {
    state.report(node, `Unknown tag @${unknown.name}`);
    return undefined;
  }
  if (tags.some((tag) => tag.name === "xmlIgnore")) {
    return undefined;
  }
  const kindTags = tags.filter((tag) => KIND_TAGS.includes(tag.name));
  if (kindTags.length > 1) {
    state.report(node, `Only one of ${KIND_TAGS.map((tag) => `@${tag}`).join(", ")} may be used`);
    return undefined;
  }
  const [kindTag] = kindTags;
  const kind = kindTag?.name ?? "xmlElement";
  const itemTag = tags.find((tag) => tag.name === "xmlItem");
  if (itemTag !== undefined && kind !== "xmlList") {
    state.report(node, "@xmlItem requires @xmlList");
    return undefined;
  }
  const optional = (property.flags & SymbolFlags.Optional) !== 0;
  const declared = state.checker.getTypeOfSymbol(property);
  // Strip `undefined` from optional properties, and `null`, which is kept as `nullable`.
  const type = withoutNull(state, declared);
  const nullable = allowsNull(declared);
  if (nullable && kind !== "xmlElement") {
    state.report(node, NIL_REQUIREMENT);
    return undefined;
  }
  const xmlName = tagText(kindTag) || property.name;
  const declaringSymbol =
    declarationOf(state, own) === undefined ? undefined : declaringTypeOf(state, node);
  const base = {
    property: property.name,
    optional,
    declaredBy: declaringSymbol?.name ?? ownerName,
    alias: aliasOfProperty(state, node),
    doc: docOf(state, own),
    annotations: annotationsOf(state, own),
  };
  const tokensTag = tags.find((tag) => tag.name === "xmlTokens");
  if (tokensTag !== undefined && kind !== "xmlElement") {
    state.report(
      node,
      "@xmlTokens applies to elements only; attribute and text arrays are always lists",
    );
    return undefined;
  }
  const namespaceTag = tags.find((tag) => tag.name === "xmlNamespace");
  if (
    namespaceTag !== undefined &&
    kind !== "xmlElement" &&
    kind !== "xmlList" &&
    kind !== "xmlAttribute"
  ) {
    state.report(node, "@xmlNamespace applies to elements and attributes only");
    return undefined;
  }
  const declaring =
    declarationOf(state, own) === undefined ? undefined : declaringTypeOf(state, node);
  let namespace = declaring === undefined ? readingNamespace : typeNamespaceOf(state, declaring);
  if (namespaceTag !== undefined) {
    const parsed = parseNamespace(state, namespaceTag, node, true);
    if (parsed === null) {
      return undefined;
    }
    namespace = parsed;
  }

  switch (kind) {
    case "xmlKind":
      if (!isStringLiteral(type)) {
        state.report(node, "@xmlKind requires a single string literal type");
        return undefined;
      }
      // A name on the tag is the element's; without one, the literal is.
      if (tagText(kindTag) !== "" && !validName(state, xmlName, node)) {
        return undefined;
      }
      return { ...base, kind: "kind", value: type.value, xmlName: tagText(kindTag) || type.value };
    case "xmlNil":
      if (optional || !isTrue(state, type)) {
        state.report(node, "@xmlNil requires a property of type true that is not optional");
        return undefined;
      }
      return { ...base, kind: "nil" };
    case "xmlType": {
      if (!isStringLiteral(type)) {
        state.report(node, "@xmlType requires a single string literal type");
        return undefined;
      }
      const typeTag = tags.find((tag) => tag.name === "xmlType");
      const parsed = typeTag === undefined ? undefined : parseNamespace(state, typeTag, node, true);
      if (parsed === null) {
        return undefined;
      }
      // A bare @xmlType names a type in its declaring type's namespace.
      return { ...base, kind: "typeName", value: type.value, namespace: parsed ?? namespace };
    }
    case "xmlAny":
      if (!isXmlNodeArray(state, type)) {
        state.report(node, "@xmlAny requires an XmlNode[] type");
        return undefined;
      }
      return { ...base, kind: "any" };
    case "xmlAnyAttribute":
      if (!isStringRecord(state, type)) {
        state.report(node, "@xmlAnyAttribute requires a Record<string, string> type");
        return undefined;
      }
      return { ...base, kind: "anyAttribute" };
    case "xmlAttribute":
    case "xmlText": {
      const item = arrayElementOf(state, type);
      const read = item === undefined ? scalarOf(type) : tokensOf(item);
      const scalar =
        read === undefined ? undefined : literalsInSourceOrder(state, read, typeNodeOf(node));
      if (scalar === undefined) {
        state.report(node, `@${kind} ${SCALAR_REQUIREMENT}`);
        return undefined;
      }
      if (kind === "xmlText") {
        return { ...base, kind: "text", type: scalar };
      }
      // Unprefixed attributes are in no namespace, whatever their element's.
      const attributeNamespace =
        namespaceTag === undefined
          ? undefined
          : (parseNamespace(state, namespaceTag, node, true) ?? undefined);
      return validName(state, xmlName, node)
        ? { ...base, kind: "attribute", xmlName, namespace: attributeNamespace, type: scalar }
        : undefined;
    }
    default:
      break;
  }
  const element = arrayElementOf(state, type);
  if (tokensTag !== undefined) {
    const tokens = element === undefined ? undefined : tokensOf(element);
    if (tokens === undefined) {
      state.report(node, TOKENS_REQUIREMENT);
      return undefined;
    }
    return validName(state, xmlName, node)
      ? {
          ...base,
          kind: "element",
          xmlName,
          namespace,
          type: tokens,
          repeated: false,
          nillable: nullable,
        }
      : undefined;
  }
  if (nullable && element !== undefined) {
    state.report(node, NIL_REQUIREMENT);
    return undefined;
  }
  // Repeated elements are nil one by one: `(T | null)[]`.
  const nillable = element === undefined ? nullable : allowsNull(element);
  if (kind === "xmlList") {
    if (element === undefined) {
      state.report(node, "@xmlList requires an array type");
      return undefined;
    }
    const itemName = tagText(itemTag) || "item";
    if (!validName(state, xmlName, node) || !validName(state, itemName, node)) {
      return undefined;
    }
    const valueType = valueTypeOf(state, element, node);
    return valueType === undefined
      ? undefined
      : { ...base, kind: "list", xmlName, itemName, namespace, type: valueType };
  }
  const declaredSingle = element === undefined ? type : withoutNull(state, element);
  const declaredUnion = isUnion(declaredSingle) ? declaredSingle.getTypes() : [];
  const split = splitNil(state, declaredUnion);
  const union = split?.values ?? declaredUnion;
  const [only] = union;
  const single =
    split !== undefined && union.length === 1 && only !== undefined ? only : declaredSingle;
  const nil = split === undefined ? undefined : nilMemberOf(state, split, nillable, node);
  if (split !== undefined && nil === undefined) {
    return undefined;
  }
  const objects = union.filter(isObject);
  // The kind wins when the members have both: it says which element each of them is.
  if (
    objects.length > (split === undefined ? 0 : 1) &&
    objects.length === union.length &&
    objects.every((member) => typeNameOf(state, member) !== undefined) &&
    !haveKinds(state, objects)
  ) {
    return validName(state, xmlName, node)
      ? typedOf(
          state,
          inSourceOrder(state, objects, node),
          base,
          element !== undefined,
          nillable,
          xmlName,
          namespace,
          node,
          nil,
        )
      : undefined;
  }
  const strings = union.filter((member) => (member.flags & TypeFlags.String) !== 0);
  if (
    split === undefined &&
    objects.length > 0 &&
    strings.length <= 1 &&
    objects.length + strings.length === union.length
  ) {
    if (nillable) {
      state.report(node, NIL_REQUIREMENT);
      return undefined;
    }
    if (tagText(kindTag) !== "") {
      state.report(
        node,
        "Element names of union members come from @xmlKind; remove the name from @xmlElement",
      );
      return undefined;
    }
    if (strings.length === 1 && element === undefined) {
      state.report(node, "A union with string reads mixed content and must be an array");
      return undefined;
    }
    return choiceOf(
      state,
      inSourceOrder(state, objects, node),
      base,
      element !== undefined,
      strings.length === 1,
      namespace,
      node,
    );
  }
  if (!validName(state, xmlName, node)) {
    return undefined;
  }
  const valueType = valueTypeOf(state, single, node);
  if (valueType?.kind === "object" && nilOf(state, single) !== undefined) {
    state.nilAlone.push({ name: valueType.name, node });
  }
  return valueType === undefined
    ? undefined
    : {
        ...base,
        kind: "element",
        xmlName,
        namespace,
        type: valueType,
        repeated: element !== undefined,
        nillable,
        nil,
      };
}

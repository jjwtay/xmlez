/** Describes a type: its namespace, base and fields. */

import type { Node } from "typescript/ast";
import { isClassDeclaration } from "typescript/ast/is";
import { type Symbol as TsSymbol, SymbolFlags } from "typescript/sync";
import {
  type FieldModel,
  type Namespace,
  type TypeModel,
  clark,
  elementNamesOf,
} from "../model.js";
import { annotationsOf, docOf, xmlTags } from "./jsdoc.js";
import { parseNamespace } from "./namespaces.js";
import { declarationOf, lastDeclared } from "./declarations.js";
import { fieldOf } from "./fields.js";
import { baseOf, inheritedFirst } from "./inheritance.js";
import { reportIgnoredTags } from "./ignored-tags.js";
import { withNumberTags } from "./number-tags.js";
import { withOpenGroup } from "./open-groups.js";
import { withXmlDefault } from "./xml-defaults.js";
import type { Extraction } from "./state.js";

/** Tags that may appear on at most one property of a type. */
function singletonTagOf(field: FieldModel): string | undefined {
  switch (field.kind) {
    case "text":
      return "@xmlText";
    case "kind":
      return "@xmlKind";
    case "typeName":
      return "@xmlType";
    case "nil":
      return "@xmlNil";
    case "any":
      return "@xmlAny";
    case "anyAttribute":
      return "@xmlAnyAttribute";
    default:
      return undefined;
  }
}

function writeAttributeName(namespace: Namespace | undefined, local: string): string {
  return namespace === undefined ? local : `${namespace.prefix}:${local}`;
}

export function describe(state: Extraction, name: string, symbol: TsSymbol, node: Node): TypeModel {
  // Types can come from other files than the ones that are searched for roots.
  reportIgnoredTags(state, node);
  const fields: FieldModel[] = [];
  const attributeNames = new Set<string>();
  const elementNames = new Set<string>();
  const singletons = new Set<string>();
  let textReader: "xmlText" | "mixed" | undefined;
  const tag = xmlTags(state, symbol).find((candidate) => candidate.name === "xmlNamespace");
  const namespace =
    tag === undefined ? undefined : (parseNamespace(state, tag, node, false) ?? undefined);
  for (const property of inheritedFirst(state, symbol)) {
    // A class's methods and accessors are behaviour, not content.
    if ((property.flags & (SymbolFlags.Method | SymbolFlags.Accessor)) !== 0) {
      continue;
    }
    const read = fieldOf(state, property, node, namespace, name);
    const at = declarationOf(state, property) ?? node;
    const tags = xmlTags(state, lastDeclared(state, property));
    const tagNames = new Set(tags.map((candidate) => candidate.name));
    const numbered = read === undefined ? undefined : withNumberTags(state, read, tagNames, at);
    const grouped =
      numbered === undefined ? undefined : withOpenGroup(state, numbered, tagNames, at);
    const defaultTag = tags.find((candidate) => candidate.name === "xmlDefault");
    const field =
      grouped === undefined ? undefined : withXmlDefault(state, grouped, defaultTag, at);
    if (field === undefined) {
      continue;
    }
    const mixed = field.kind === "choice" && field.text;
    if (field.kind === "text" || mixed) {
      if (textReader !== undefined && (textReader === "mixed" || mixed)) {
        state.report(
          at,
          "Only one property may read text: use @xmlText or a union with string, not both",
        );
        continue;
      }
      textReader ??= mixed ? "mixed" : "xmlText";
    }
    const singleton = singletonTagOf(field);
    if (singleton !== undefined) {
      if (singletons.has(singleton)) {
        state.report(at, `Only one ${singleton} property is allowed per type`);
        continue;
      }
      singletons.add(singleton);
    }
    if (field.kind === "attribute") {
      if (field.namespace !== undefined && field.xmlName.includes(":")) {
        state.report(at, `Prefixed name "${field.xmlName}" cannot be used in a namespace`);
        continue;
      }
      const attributeName = clark({ local: field.xmlName, namespace: field.namespace });
      if (attributeNames.has(attributeName)) {
        state.report(
          at,
          `Duplicate attribute name "${writeAttributeName(field.namespace, field.xmlName)}"`,
        );
        continue;
      }
      attributeNames.add(attributeName);
    }
    const names = elementNamesOf(field);
    const duplicate = names.find((element) => elementNames.has(clark(element)));
    if (duplicate !== undefined) {
      state.report(at, `Duplicate element name "${duplicate.local}"`);
      continue;
    }
    for (const element of names) {
      elementNames.add(clark(element));
    }
    const prefixed = [
      ...names,
      ...(field.kind === "list" ? [{ local: field.itemName, namespace: field.namespace }] : []),
    ].find((element) => element.namespace !== undefined && element.local.includes(":"));
    if (prefixed !== undefined) {
      state.report(at, `Prefixed name "${prefixed.local}" cannot be used in a namespace`);
      continue;
    }
    fields.push(field);
  }
  if (singletons.has("@xmlNil") && !singletons.has("@xmlKind")) {
    state.nilWithoutKind.set(name, node);
  }
  return {
    name,
    fileName: node.getSourceFile().fileName,
    namespace,
    fields,
    isClass: isClassDeclaration(node),
    base: baseOf(state, node),
    doc: docOf(state, symbol),
    annotations: annotationsOf(state, symbol),
  };
}

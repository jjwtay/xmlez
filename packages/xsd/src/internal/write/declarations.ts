/** Writes the top-level components: types, elements, attribute groups and simple types. */

import type { AliasModel, TypeModel } from "@xmlez/xml-docs";
import type { Element } from "../../model.js";
import { tag, tags } from "./tags.js";
import { ELEMENT_KEYS } from "./keys.js";
import type { DocumentBuilder } from "./builder.js";
import { optional } from "./optional.js";
import { annotationOf } from "./annotation.js";
import { inlineSimpleType, simpleTypeOf, simpleTypeName } from "./simple-types.js";
import { anyAttributeOf, attributeDeclarations } from "./attributes.js";
import { elementBase, isComplexType, isElement, isSkipped } from "./classify.js";
import { complexTypeName, typeNameOf } from "./type-names.js";
import { complexType } from "./complex-type.js";
import type { WriterState } from "./state.js";

export function elementDeclaration(
  state: WriterState,
  name: string,
  attributes: ReadonlyMap<string, string>,
  document: DocumentBuilder,
  content: TypeModel | undefined,
  context: string,
  doc?: string,
): Element {
  const text = (key: string): string | undefined => attributes.get(key);
  const qname = (key: string): string | undefined => {
    const value = text(key);
    return value === undefined || value === ""
      ? undefined
      : state.rewrite(value, document, context);
  };
  const flag = (key: string): boolean | undefined =>
    text(key) === undefined ? undefined : text(key) === "true";
  const annotation = annotationOf(text("doc") ?? doc);
  const inline = text("simpleType");
  const simpleType =
    inline === undefined ? undefined : inlineSimpleType(state, inline, document, context);
  const element: Element = {
    kind: "element",
    name,
    ...optional("type", qname("type")),
    ...optional("substitutionGroup", qname("substitutionGroup")),
    ...optional("default", text("default")),
    ...optional("fixed", text("fixed")),
    ...optional("nillable", flag("nillable")),
    ...optional("abstract", flag("abstract")),
    ...optional("final", text("final")),
    ...optional("block", text("block")),
    ...optional("annotation", annotation),
    // An inline type's documentation is the element's.
    ...(content === undefined
      ? {}
      : { typeDefinition: complexType(state, content, document, false) }),
    ...optional("typeDefinition", simpleType),
  };
  return element;
}

/** An attribute group defined by a type's attributes. */
function writeAttributeGroup(state: WriterState, type: TypeModel, qname: string): void {
  const context = `type ${type.name}`;
  const name = state.resolve(qname, context);
  const document = state.document(name.namespace);
  const anyAttribute = anyAttributeOf(state, type.fields, context);
  document.content.push({
    kind: "attributeGroup",
    name: name.local,
    ...optional("annotation", annotationOf(type.doc)),
    attributes: attributeDeclarations(state, type.fields, document, context),
    ...optional("anyAttribute", anyAttribute),
  });
}

export function writeType(state: WriterState, type: TypeModel): void {
  const groupDefinition = tag(type.annotations, "xsdAttributeGroupDef");
  if (groupDefinition !== undefined) {
    writeAttributeGroup(state, type, groupDefinition);
    return;
  }
  if (isSkipped(type)) {
    return;
  }
  if (isComplexType(state, type)) {
    const name = complexTypeName(state, type);
    const document = state.document(name.namespace);
    document.content.push({ ...complexType(state, type, document), name: name.local });
  }
  if (isElement(state, type)) {
    const tagged = tag(type.annotations, "xsdElement");
    const context = `type ${type.name}`;
    const parsed =
      tagged === undefined ? new Map<string, string>() : state.parse(tagged, ELEMENT_KEYS, context);
    const namespace = type.namespace?.uri ?? state.mainNamespace;
    const name = parsed.get("name") ?? state.model.roots.get(type.name) ?? type.name;
    const document = state.document(namespace);
    if (!parsed.has("type") && tagged === undefined) {
      const base = elementBase(state, type);
      const typeName = base === undefined ? complexTypeName(state, type) : typeNameOf(state, base);
      if (typeName !== undefined) {
        parsed.set("type", state.write(typeName, document));
      }
    }
    document.content.push(
      elementDeclaration(
        state,
        name,
        parsed,
        document,
        parsed.has("type") ? undefined : type,
        context,
        type.doc,
      ),
    );
  }
}

export function writeAlias(state: WriterState, alias: AliasModel): void {
  if (tag(alias.annotations, "xsdAnonymous") !== undefined) {
    return;
  }
  const name = simpleTypeName(state, alias);
  const document = state.document(name.namespace);
  const context = `type ${alias.name}`;
  const attributes = state.parse(
    tags(alias.annotations, "xsdAttributes").join(" "),
    new Set(["final"]),
    context,
  );
  document.content.push({
    ...simpleTypeOf(state, alias.type, alias.annotations, document, context),
    name: name.local,
    ...optional("final", attributes.get("final")),
    ...optional("annotation", annotationOf(alias.doc)),
  });
}

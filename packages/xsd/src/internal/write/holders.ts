/** Reads `@xsdSchema` holders: target namespaces, prefixes, schema attributes and global attributes. */

import type { TypeModel } from "@xmlez/xml-docs";
import { tag, tags } from "./tags.js";
import { ELEMENT_KEYS, GLOBAL_ATTRIBUTE_KEYS, SCHEMA_KEYS } from "./keys.js";
import { optional } from "./optional.js";
import { annotationOf } from "./annotation.js";
import { inlineSimpleType } from "./simple-types.js";
import { elementDeclaration } from "./declarations.js";
import type { WriterState } from "./state.js";

export function holderNamespace(holder: TypeModel | undefined): string | undefined {
  const target = holder === undefined ? undefined : tag(holder.annotations, "xsdTargetNamespace");
  return target?.split(/\s+/)[0] || undefined;
}

export function readHolderNamespaces(state: WriterState, holder: TypeModel): void {
  const target = tag(holder.annotations, "xsdTargetNamespace");
  if (target !== undefined) {
    const [uri, prefix] = target.split(/\s+/);
    if (uri !== undefined && prefix !== undefined) {
      state.bind(prefix, uri);
    }
  }
  for (const text of tags(holder.annotations, "xsdPrefix")) {
    const [prefix, uri] = text.split(/\s+/);
    if (uri !== undefined && prefix !== undefined) {
      state.bind(prefix, uri);
    }
  }
}

export function readHolder(state: WriterState, holder: TypeModel): void {
  const document = state.document(holderNamespace(holder));
  document.explicit = true;
  document.location = tag(holder.annotations, "xsdSchema") ?? document.location;
  document.doc = holder.doc;
  document.attributes.clear();
  const attributes = state.attributesOf(
    holder.annotations,
    SCHEMA_KEYS,
    `schema ${document.location}`,
  );
  for (const [key, value] of attributes) {
    document.attributes.set(key, value);
  }
  document.appinfo.push(...tags(holder.annotations, "xsdAppinfo"));
  for (const text of tags(holder.annotations, "xsdImport")) {
    const [namespace, location] = text.split(/\s+/);
    if (namespace !== undefined) {
      document.imports.push({ namespace, location });
    }
  }
  for (const text of tags(holder.annotations, "xsdAttribute")) {
    const context = `schema ${document.location}`;
    const parsed = state.parse(text, GLOBAL_ATTRIBUTE_KEYS, context);
    const name = parsed.get("name");
    if (name === undefined) {
      state.warn(`${context}: @xsdAttribute needs a name`);
      continue;
    }
    const type = parsed.get("type");
    const inline = parsed.get("simpleType");
    document.content.push({
      kind: "attribute",
      name,
      ...optional(
        "type",
        type === undefined || type === "" ? undefined : state.rewrite(type, document, context),
      ),
      ...optional("default", parsed.get("default")),
      ...optional("fixed", parsed.get("fixed")),
      ...optional("annotation", annotationOf(parsed.get("doc"))),
      ...optional(
        "simpleType",
        inline === undefined ? undefined : inlineSimpleType(state, inline, document, context),
      ),
    });
  }
  for (const text of tags(holder.annotations, "xsdElement")) {
    const context = `schema ${document.location}`;
    const parsed = state.parse(text, ELEMENT_KEYS, context);
    const name = parsed.get("name");
    if (name === undefined) {
      state.warn(`${context}: @xsdElement needs a name`);
      continue;
    }
    document.content.push(elementDeclaration(state, name, parsed, document, undefined, context));
  }
}

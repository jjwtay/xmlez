/** Round-trip declarations that hold what belongs to no type: attribute groups, global attributes and schema documents. */

import { formatAttributes, splitClarkName } from "@xmlez/xsd";
import type { XmlNode } from "@xmlez/adapter";
import { documentationOf, pascalCase } from "../text.js";
import type { Context, ObjectDecl, Prop } from "./decl.js";
import { elementEntries, globalAttributeEntries } from "./xsd-element-tags.js";
import { readAttributes } from "./attributes.js";
import type { GeneratorState } from "./state.js";

/** The text of an `<appinfo>`, on one line. */
function appinfoText(nodes: readonly XmlNode[] | undefined): string {
  return (nodes ?? [])
    .map((node) => ("#text" in node ? String(node["#text"]) : ""))
    .join("")
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** In round trips, a declaration per attribute group, its attributes as properties. */
export function addAttributeGroups(state: GeneratorState): void {
  for (const { key, node, document } of state.set.attributeGroups.values()) {
    const { local } = splitClarkName(key);
    const name = state.reserve(pascalCase(local), "Group");
    const context: Context = {
      document,
      label: `attributeGroup "${local}"`,
      owner: name,
      order: state.orderOf(node),
    };
    const props: Prop[] = [];
    readAttributes(state, node.attributes, node.anyAttribute, context, props);
    state.addDecl<ObjectDecl>({
      seq: state.decls.length,
      form: "object",
      name,
      order: context.order,
      doc: documentationOf(node.annotation),
      props,
      xsd: [`@xsdAttributeGroupDef ${state.qname(key, document)}`],
    });
  }
}

/**
 * One empty declaration per schema document, holding what belongs to the
 * document itself, and the global elements no declaration stands for.
 */
export function addHolders(state: GeneratorState): void {
  const holders = state.set.documents.map((document, index) => {
    const { schema } = document;
    const location = document.location.split("/").at(-1) ?? document.location;
    const name = state.reserve(`${pascalCase(location.replace(/\.xsd$/, ""))}Schema`, "Holder");
    const tags = [`@xsdSchema ${location}`];
    if (document.targetNamespace !== undefined) {
      tags.push(
        `@xsdTargetNamespace ${document.targetNamespace} ${state.prefixFor(document.targetNamespace, document)}`,
      );
    }
    const attributes: [string, string][] = [];
    for (const key of [
      "elementFormDefault",
      "attributeFormDefault",
      "version",
      "finalDefault",
      "blockDefault",
    ] as const) {
      const value = schema[key];
      if (value !== undefined) {
        attributes.push([key, value]);
      }
    }
    if (attributes.length > 0) {
      tags.push(`@xsdAttributes ${formatAttributes(attributes)}`);
    }
    const annotations = schema.content.filter((item) => item.kind === "annotation");
    for (const annotation of annotations) {
      for (const item of annotation.items) {
        if (item.kind === "appinfo") {
          tags.push(`@xsdAppinfo ${appinfoText(item.content)}`);
        }
      }
    }
    for (const item of schema.content) {
      if (item.kind === "import" && item.namespace !== undefined) {
        tags.push(`@xsdImport ${item.namespace} ${item.schemaLocation ?? ""}`.trimEnd());
      }
    }
    for (const { key, node, document: home } of state.set.attributes.values()) {
      if (home === document) {
        const doc = documentationOf(node.annotation);
        tags.push(
          `@xsdAttribute ${formatAttributes([
            ["name", splitClarkName(key).local],
            ...globalAttributeEntries(state, node, document),
            ...(doc === undefined ? [] : [["doc", doc] as [string, string]]),
          ])}`,
        );
      }
    }
    for (const { key, node, document: home } of state.set.elements.values()) {
      if (home === document && !state.built.has(`element ${key}`)) {
        const entries = elementEntries(state, node, document);
        const doc = documentationOf(node.annotation);
        tags.push(
          `@xsdElement ${formatAttributes([
            ["name", splitClarkName(key).local],
            ...entries,
            ...(doc === undefined ? [] : [["doc", doc] as [string, string]]),
          ])}`,
        );
      }
    }
    const docs = annotations
      .map((annotation) => documentationOf(annotation))
      .filter((doc) => doc !== undefined);
    return {
      seq: index,
      form: "object" as const,
      name,
      order: -1,
      doc: docs.length === 0 ? undefined : docs.join("\n\n"),
      props: [],
      xsd: tags,
    };
  });
  // Prefixes are complete once every holder has its tags.
  const prefixTags = [...state.prefixes].map(([uri, prefix]) => `@xsdPrefix ${prefix} ${uri}`);
  for (const holder of holders) {
    state.addDecl<ObjectDecl>({ ...holder, xsd: [...holder.xsd, ...prefixTags] });
  }
}

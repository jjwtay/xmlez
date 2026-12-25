/** Makes schema elements of the elements of a DTD. */

import type { ElementDeclaration, Occurs, Particle } from "../dtd.js";
import { attributesOf } from "./attributes.js";
import type { XmlElement } from "./print.js";
import { documentOf, expanded, reference, type DocumentParts, type WriteState } from "./state.js";

const OCCURS: Readonly<Record<Occurs, Readonly<Record<string, string>>>> = {
  "": {},
  "?": { minOccurs: "0" },
  "*": { minOccurs: "0", maxOccurs: "unbounded" },
  "+": { maxOccurs: "unbounded" },
};

function particle(
  state: WriteState,
  from: DocumentParts,
  item: Particle,
  owner: ElementDeclaration,
): XmlElement {
  if ("items" in item) {
    return {
      name: item.separator === "|" ? "xs:choice" : "xs:sequence",
      attributes: OCCURS[item.occurs],
      children: item.items.map((each) => particle(state, from, each, owner)),
    };
  }
  if (!state.dtd.elements.has(item.element) && !state.undeclared.has(item.element)) {
    state.undeclared.set(item.element, owner.position);
  }
  const ref = reference(state, from, expanded(state, item.element, owner.position));
  return { name: "xs:element", attributes: { ref, ...OCCURS[item.occurs] } };
}

/** The `xs:complexType` of an element, or nothing for text alone. */
function complexType(
  state: WriteState,
  from: DocumentParts,
  element: ElementDeclaration,
): XmlElement | undefined {
  const { model } = element;
  const attributes = attributesOf(state, from, element);
  switch (model.kind) {
    case "empty":
      return { name: "xs:complexType", children: attributes };
    case "any": {
      const any = { namespace: "##any", processContents: "lax", ...OCCURS["*"] };
      const content = { name: "xs:sequence", children: [{ name: "xs:any", attributes: any }] };
      return {
        name: "xs:complexType",
        attributes: { mixed: "true" },
        children: [content, ...attributes],
      };
    }
    case "children":
      return {
        name: "xs:complexType",
        children: [particle(state, from, model.group, element), ...attributes],
      };
    case "mixed": {
      if (model.elements.length > 0) {
        const items = model.elements.map((name) => ({ element: name, occurs: "" }) as const);
        const choice = particle(state, from, { separator: "|", items, occurs: "*" }, element);
        return {
          name: "xs:complexType",
          attributes: { mixed: "true" },
          children: [choice, ...attributes],
        };
      }
      if (attributes.length === 0) {
        return undefined;
      }
      const extension = {
        name: "xs:extension",
        attributes: { base: "xs:string" },
        children: attributes,
      };
      return {
        name: "xs:complexType",
        children: [{ name: "xs:simpleContent", children: [extension] }],
      };
    }
  }
}

/** Adds an element of the DTD to the document of its namespace. */
export function addElement(state: WriteState, element: ElementDeclaration): void {
  const { namespace, local } = expanded(state, element.name, element.position);
  const document = documentOf(state, namespace);
  const type = complexType(state, document, element);
  const documentation = {
    name: "xs:annotation",
    children: [{ name: "xs:documentation", children: element.documentation }],
  };
  document.elements.push({
    name: "xs:element",
    attributes: { name: local, type: type === undefined ? "xs:string" : undefined },
    children: [
      ...(element.documentation === "" ? [] : [documentation]),
      ...(type === undefined ? [] : [type]),
    ],
  });
}

/** Adds the elements that are used and not declared, with any content. */
export function addUndeclared(state: WriteState): void {
  for (const [name, position] of state.undeclared) {
    const { namespace, local } = expanded(state, name, position);
    documentOf(state, namespace).elements.push({
      name: "xs:element",
      attributes: { name: local, type: "xs:anyType" },
    });
  }
}

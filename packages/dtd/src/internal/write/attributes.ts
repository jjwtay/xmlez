/** Makes schema attributes of the attributes of an element. */

import type { AttributeDeclaration, AttributeType, ElementDeclaration } from "../dtd.js";
import { declaresNamespace } from "./namespaces.js";
import type { XmlElement } from "./print.js";
import { documentOf, expanded, reference, type DocumentParts, type WriteState } from "./state.js";

/** An `xs:attribute` with a name and a type. */
export function typedAttribute(
  name: string,
  type: AttributeType,
  use: Readonly<Record<string, string | undefined>> = {},
): XmlElement {
  if ("name" in type) {
    const base = type.name === "CDATA" ? "xs:string" : `xs:${type.name}`;
    return { name: "xs:attribute", attributes: { name, type: base, ...use } };
  }
  const children = type.values.map((value) => ({ name: "xs:enumeration", attributes: { value } }));
  const restriction = { name: "xs:restriction", attributes: { base: "xs:NMTOKEN" }, children };
  return {
    name: "xs:attribute",
    attributes: { name, ...use },
    children: [{ name: "xs:simpleType", children: [restriction] }],
  };
}

/** A type for an attribute that elements declare differently: a schema has only one for it. */
function commonType(one: AttributeType, other: AttributeType): AttributeType {
  if ("values" in one && "values" in other) {
    return { values: [...new Set([...one.values, ...other.values])] };
  }
  return "name" in one && "name" in other && one.name === other.name ? one : { name: "CDATA" };
}

function attribute(
  state: WriteState,
  from: DocumentParts,
  { name, type, required, fixed, value, position }: AttributeDeclaration,
): XmlElement {
  const use = {
    use: required ? "required" : undefined,
    [fixed ? "fixed" : "default"]: value,
  };
  if (!name.includes(":")) {
    return typedAttribute(name, type, use);
  }
  const full = expanded(state, name, position);
  const ref = reference(state, from, full);
  const { attributes } = documentOf(state, full.namespace);
  const known = attributes.get(full.local);
  attributes.set(full.local, known === undefined ? type : commonType(known, type));
  return { name: "xs:attribute", attributes: { ref, ...use } };
}

/** The attributes of an element, for its document. */
export function attributesOf(
  state: WriteState,
  from: DocumentParts,
  { name }: ElementDeclaration,
): readonly XmlElement[] {
  return [...(state.dtd.attributes.get(name)?.values() ?? [])]
    .filter((each) => !declaresNamespace(each.name))
    .map((each) => attribute(state, from, each));
}

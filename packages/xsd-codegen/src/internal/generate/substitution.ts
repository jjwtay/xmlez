/** Substitution group heads, and whether an element has complex content. */

import { type Element, type SchemaDocument, XSD_NAMESPACE, splitClarkName } from "@xmlez/xsd";
import type { GeneratorState } from "./state.js";

export function headOf(state: GeneratorState, node: Element, document: SchemaDocument) {
  const [qname] = node.substitutionGroup?.split(/\s+/).filter(Boolean) ?? [];
  const key = qname === undefined ? undefined : state.set.resolveQName(qname, document);
  return key === undefined ? undefined : state.set.elements.get(key);
}

export function isComplexElement(
  state: GeneratorState,
  node: Element,
  document: SchemaDocument | undefined,
  depth = 0,
): boolean {
  if (node.typeDefinition !== undefined) {
    return node.typeDefinition.kind === "complexType";
  }
  if (document === undefined || depth > 16) {
    return false;
  }
  if (node.type !== undefined) {
    const key = state.set.resolveQName(node.type, document);
    if (key === undefined || key === `{${XSD_NAMESPACE}}anyType`) {
      // An unresolved type becomes AnyType, with a warning.
      return true;
    }
    const type = state.set.types.get(key);
    return type === undefined
      ? splitClarkName(key).namespace !== XSD_NAMESPACE
      : type.node.kind === "complexType";
  }
  const head = headOf(state, node, document);
  return head === undefined ? true : isComplexElement(state, head.node, head.document, depth + 1);
}

/** Elements whose value is an XSD list, which xml-docs reads as an array. */

import { type Element, XSD_NAMESPACE, splitClarkName } from "@xmlez/xsd";
import { builtInInfo } from "../simple.js";
import type { Context, Typed } from "./decl.js";
import { headOf } from "./substitution.js";
import { simpleInfoOfKey, simpleInfoOfNode } from "./simple-info.js";
import type { GeneratorState } from "./state.js";

function hasListValue(
  state: GeneratorState,
  node: Element,
  context: Context,
  depth: number,
): boolean {
  if (node.typeDefinition !== undefined) {
    return (
      node.typeDefinition.kind === "simpleType" &&
      simpleInfoOfNode(state, node.typeDefinition, context).list === true
    );
  }
  if (node.type !== undefined) {
    const key = state.set.resolveQName(node.type, context.document);
    if (key === undefined) {
      return false;
    }
    const { namespace, local } = splitClarkName(key);
    if (namespace === XSD_NAMESPACE) {
      return builtInInfo(local, state.numbers).list === true;
    }
    return (
      state.set.types.get(key)?.node.kind === "simpleType" &&
      simpleInfoOfKey(state, key, context).list === true
    );
  }
  const head = depth > 16 ? undefined : headOf(state, node, context.document);
  return (
    head !== undefined &&
    hasListValue(state, head.node, { ...context, document: head.document }, depth + 1)
  );
}

/**
 * The type of an element property, marked as a list when the element's
 * value is one. Repeated lists would be arrays of arrays, which xml-docs
 * does not read: each is then one string.
 */
export function listAware(
  state: GeneratorState,
  node: Element,
  context: Context,
  repeated: boolean,
  typed: Typed,
): Typed & { readonly tokens?: boolean } {
  if (!hasListValue(state, node, context, 0)) {
    return typed;
  }
  if (repeated) {
    state.warn(
      context,
      `element "${node.name ?? node.ref ?? ""}" repeats and has a list value; each is read as one string`,
    );
    return { type: "string" };
  }
  return { ...typed, tokens: true };
}

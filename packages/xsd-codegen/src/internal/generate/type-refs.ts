/** Turns references to types into TypeScript type names. */

import { type Element, XSD_NAMESPACE, splitClarkName } from "@xmlez/xsd";

import { builtInInfo, expressionOf } from "../simple.js";
import { ANY_TYPE, type Context, type ObjectDecl, type SimpleValue, type Typed } from "./decl.js";
import { headOf } from "./substitution.js";
import { simpleInfoOfKey, simpleInfoOfNode } from "./simple-info.js";
import { wrapperXsd } from "./xsd-element-tags.js";
import type { GeneratorState } from "./state.js";

export function ensureAnyType(state: GeneratorState): string {
  if (!state.built.has(ANY_TYPE)) {
    state.usesXmlNode = true;
    state.built.set(
      ANY_TYPE,
      state.addDecl<ObjectDecl>({
        seq: state.decls.length,
        form: "object",
        name: ANY_TYPE,
        order: Number.MAX_SAFE_INTEGER,
        ...wrapperXsd(state),
        props: [
          { name: "content", tag: "any", type: "XmlNode", optional: true, array: true },
          {
            name: "otherAttributes",
            tag: "anyAttribute",
            type: "",
            optional: true,
            array: false,
          },
        ],
      }),
    );
  }
  return ANY_TYPE;
}

/** The TypeScript type of a QName type reference, and whether it is an object type. */
export function typeReference(
  state: GeneratorState,
  qname: string,
  context: Context,
): { readonly name: string; readonly complex: boolean; readonly simple?: SimpleValue } {
  const key = state.set.resolveQName(qname, context.document);
  if (key !== undefined) {
    const { namespace, local } = splitClarkName(key);
    if (namespace === XSD_NAMESPACE) {
      const info = builtInInfo(local, state.numbers);
      return local === "anyType"
        ? { name: ensureAnyType(state), complex: true }
        : { name: expressionOf(info), complex: false, simple: { info, named: false } };
    }
    const component = state.set.types.get(key);
    if (component !== undefined) {
      const name = state.resolve.type(key);
      return component.node.kind === "complexType"
        ? { name, complex: true }
        : {
            name,
            complex: false,
            simple: { info: simpleInfoOfKey(state, key, context), named: true },
          };
    }
  }
  state.warn(context, `type "${qname}" could not be resolved; using ${ANY_TYPE}`);
  return { name: ensureAnyType(state), complex: true };
}

/** The TypeScript type of a local or referenced element's value. */
export function elementValueType(
  state: GeneratorState,
  node: Element,
  context: Context,
  hint: string,
): Typed {
  const label = `${context.label} > element "${node.name ?? ""}"`;
  if (node.typeDefinition?.kind === "complexType") {
    return { type: state.resolve.anonymous(node.typeDefinition, hint, { ...context, label }) };
  }
  if (node.typeDefinition?.kind === "simpleType") {
    const info = simpleInfoOfNode(state, node.typeDefinition, { ...context, label });
    return { type: expressionOf(info), simple: { info, named: false } };
  }
  if (node.type !== undefined) {
    const type = typeReference(state, node.type, context);
    return { type: type.name, simple: type.simple };
  }
  const head = headOf(state, node, context.document);
  if (head !== undefined) {
    return elementValueType(state, head.node, { ...context, document: head.document }, hint);
  }
  return { type: ensureAnyType(state) };
}

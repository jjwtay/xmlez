/** Builds, once each, the declarations for named types, anonymous types and global elements. */

import { type ComplexType, formatAttributes, splitClarkName } from "@xmlez/xsd";
import { constraintTags } from "../json-schema.js";
import { expressionOf } from "../simple.js";
import { documentationOf, pascalCase } from "../text.js";
import { ANY_TYPE, type AliasDecl, type Context, type ObjectDecl } from "./decl.js";
import { simpleInfoOfKey } from "./simple-info.js";
import { simpleTypeXsd } from "./xsd-simple-tags.js";
import { elementEntries } from "./xsd-element-tags.js";
import { complexXsd } from "./xsd-content-tags.js";
import { kindProp } from "./kinds.js";
import { elementContent, fillComplex } from "./complex.js";
import type { GeneratorState } from "./state.js";

/** Gives a declaration its `@xsd*` tags: what it is, and what its content is. */
function describeContent(decl: ObjectDecl, tag: string, content: () => readonly string[]): void {
  decl.contentXsd = content;
  decl.xsd = [tag, ...content()];
}

/** The TypeScript name for a named type, building its declaration once. */
export function ensureType(state: GeneratorState, key: string): string {
  const name = state.typeNames.get(key) ?? ANY_TYPE;
  const component = state.set.types.get(key);
  if (component === undefined || state.built.has(key)) {
    return name;
  }
  const { node, document } = component;
  const context: Context = {
    document,
    label: `${node.kind} "${splitClarkName(key).local}"`,
    owner: name,
    order: state.orderOf(node),
  };
  if (node.kind === "simpleType") {
    const decl = state.addDecl<AliasDecl>({
      seq: state.decls.length,
      form: "alias",
      name,
      order: context.order,
      doc: documentationOf(node.annotation),
      type: "string",
    });
    state.built.set(key, decl);
    const info = simpleInfoOfKey(state, key, context);
    decl.type = expressionOf(info);
    decl.schema = constraintTags(info);
    if (state.roundTrip) {
      decl.xsd = simpleTypeXsd(state, key, node, document, info);
    }
    // A note for readers, left out when it would become schema documentation.
    if (node.derivation.kind === "list" && decl.doc === undefined && !state.roundTrip) {
      decl.doc = "A space-separated list.";
    }
    return name;
  }
  const decl = state.addDecl<ObjectDecl>({
    seq: state.decls.length,
    form: "object",
    name,
    order: context.order,
    doc: documentationOf(node.annotation),
    props: [],
  });
  state.built.set(key, decl);
  fillComplex(state, decl, node, context);
  if (state.roundTrip) {
    describeContent(decl, `@xsdComplexType ${state.qname(key, document)}`, () =>
      complexXsd(state, node, context, decl.props),
    );
  }
  return name;
}

export function ensureAnonymous(
  state: GeneratorState,
  node: ComplexType,
  hint: string,
  context: Context,
): string {
  const existing = state.anonymous.get(node);
  if (existing !== undefined) {
    return existing.name;
  }
  const name = state.reserve(hint, "Type");
  const decl = state.addDecl<ObjectDecl>({
    seq: state.decls.length,
    form: "object",
    name,
    order: context.order,
    doc: documentationOf(node.annotation),
    props: [],
  });
  state.anonymous.set(node, decl);
  fillComplex(state, decl, node, { ...context, owner: name });
  if (state.roundTrip) {
    describeContent(decl, "@xsdAnonymous", () => complexXsd(state, node, context, decl.props));
  }
  return name;
}

/** The declaration for a global element: its kind, its root name and its content. */
export function ensureElement(state: GeneratorState, key: string): string {
  const name =
    state.elementNames.get(key) ?? state.reserve(pascalCase(splitClarkName(key).local), "Element");
  const component = state.set.elements.get(key);
  const builtKey = `element ${key}`;
  if (component === undefined || state.built.has(builtKey)) {
    return name;
  }
  const { node, document } = component;
  const { namespace, local } = splitClarkName(key);
  const context: Context = {
    document,
    label: `element "${local}"`,
    owner: name,
    order: state.orderOf(node),
  };
  const decl = state.addDecl<ObjectDecl>({
    seq: state.decls.length,
    form: "object",
    name,
    order: context.order,
    doc: documentationOf(node.annotation),
    root: local,
    props: [kindProp(state, namespace, local)],
  });
  if (namespace !== undefined) {
    decl.namespace = namespace;
    state.prefixFor(namespace, document);
  }
  state.built.set(builtKey, decl);

  const content = elementContent(state, node, context);
  Object.assign(decl, content, { props: [...decl.props, ...content.props] });
  if (state.roundTrip) {
    const { typeDefinition } = node;
    describeContent(
      decl,
      `@xsdElement ${formatAttributes(elementEntries(state, node, document))}`.trimEnd(),
      () =>
        typeDefinition?.kind === "complexType"
          ? complexXsd(state, typeDefinition, context, decl.props)
          : [],
    );
  }
  return name;
}

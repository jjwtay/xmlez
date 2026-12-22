/** The types of elements in unions: a declaration with `kind` for each type an element can have, and for a nil one. */

import { type Element, clarkName, splitClarkName } from "@xmlez/xsd";
import { documentationOf, pascalCase } from "../text.js";
import type { Context, ObjectDecl, Prop, UnionMember } from "./decl.js";
import { kindOf, kindProp } from "./kinds.js";
import { typeChoice, typeProp } from "./xsi-type.js";
import { wrapperXsd } from "./xsd-element-tags.js";
import type { GeneratorState } from "./state.js";

/** A declaration for an element in a union, with its `kind` and more properties. */
function addMember(
  state: GeneratorState,
  name: string,
  { namespace, xmlName }: Pick<UnionMember, "namespace" | "xmlName">,
  props: readonly Prop[],
  context: Context,
): ObjectDecl {
  const decl = state.addDecl<ObjectDecl>({
    seq: state.decls.length,
    form: "object",
    name,
    order: context.order,
    props: [kindProp(state, namespace, xmlName), ...props],
    ...wrapperXsd(state),
  });
  if (namespace !== undefined) {
    decl.namespace = namespace;
    state.prefixFor(namespace, context.document);
  }
  return decl;
}

/** The member for a local element: its content plus `kind`, for each type it can have. */
export function localMember(
  state: GeneratorState,
  node: Element,
  namespace: string | undefined,
  context: Context,
): UnionMember {
  const existing = state.members.get(node);
  if (existing !== undefined) {
    return existing;
  }
  const local = node.name ?? "";
  const base = `${context.owner}${pascalCase(local)}`;
  const choice = typeChoice(state, node, context);
  // An abstract type is not one that the element can have.
  const own =
    choice === undefined || choice.declared !== undefined
      ? state.reserve(base, "Element")
      : undefined;
  const derived = (choice?.derived ?? []).map((key) => ({
    key,
    name: state.reserve(`${own ?? base}${pascalCase(splitClarkName(key).local)}`, "Element"),
  }));
  const member: UnionMember = {
    types: [...(own === undefined ? [] : [own]), ...derived.map(({ name }) => name)],
    name: own ?? base,
    nillable: node.nillable === true,
    namespace,
    xmlName: local,
    kind: kindOf(state, namespace, local),
  };
  // Before the content, which can have the element again.
  state.members.set(node, member);
  if (own !== undefined) {
    const props = choice?.declared === undefined ? [] : [typeProp(state, choice.declared, true)];
    const decl = addMember(state, own, member, props, context);
    decl.doc = documentationOf(node.annotation);
    const content = state.resolve.elementContent(node, {
      ...context,
      label: `${context.label} > element "${local}"`,
      owner: own,
    });
    Object.assign(decl, content, { props: [...decl.props, ...content.props] });
  }
  for (const { key, name } of derived) {
    const decl = addMember(state, name, member, [typeProp(state, key, false)], context);
    decl.doc = documentationOf(node.annotation);
    decl.extends = state.resolve.type(key);
  }
  return member;
}

/** The member for a global element, which keeps its declared type. */
export function globalMember(state: GeneratorState, key: string): UnionMember {
  const { namespace, local } = splitClarkName(key);
  const type = state.resolve.element(key);
  return {
    types: [type],
    name: type,
    nillable: state.set.elements.get(key)?.node.nillable === true,
    namespace,
    xmlName: local,
    kind: kindOf(state, namespace, local),
  };
}

/** The member with a type for the element with `xsi:nil`, when it is nillable. */
export function withNilType(
  state: GeneratorState,
  member: UnionMember,
  context: Context,
): UnionMember {
  if (!member.nillable || member.nilType !== undefined) {
    return member;
  }
  const key = `${member.name} ${clarkName(member.namespace, member.xmlName)}`;
  const existing = state.nilTypes.get(key);
  if (existing !== undefined) {
    return { ...member, nilType: existing };
  }
  const nilType = state.reserve(`${member.name}Nil`, "Element");
  state.nilTypes.set(key, nilType);
  const nil: Prop = { name: "nil", tag: "nil", type: "true", optional: false, array: false };
  addMember(state, nilType, member, [nil], context);
  return { ...member, nilType };
}

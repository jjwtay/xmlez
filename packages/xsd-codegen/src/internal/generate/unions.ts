/** Members of ordered unions: the elements of a repeated choice, and their wrappers. */

import {
  type AllParticle,
  type Element,
  type GroupParticle,
  type NestedParticle,
  type TypeDefParticle,
  splitClarkName,
} from "@xmlez/xsd";
import { documentationOf, pascalCase } from "../text.js";
import type { Context, ObjectDecl, UnionMember } from "./decl.js";
import { hasMember } from "./props.js";
import { kindOf, kindProp } from "./kinds.js";
import { wrapperXsd } from "./xsd-element-tags.js";
import type { GeneratorState } from "./state.js";

/** Union members for one element particle: a local element's wrapper, or a global element and its substitutes. */
export function elementMembers(
  state: GeneratorState,
  node: Element,
  context: Context,
): UnionMember[] {
  if (node.ref === undefined) {
    const local = node.name ?? "";
    const form = node.form ?? context.document.schema.elementFormDefault;
    const namespace = form === "qualified" ? context.document.targetNamespace : undefined;
    return [
      {
        type: ensureWrapper(state, node, namespace, context),
        namespace,
        xmlName: local,
        kind: kindOf(state, namespace, local),
      },
    ];
  }
  const key = state.set.resolveQName(node.ref, context.document);
  if (key === undefined || !state.set.elements.has(key)) {
    state.warn(context, `element "${node.ref}" could not be resolved and is omitted`);
    return [];
  }
  return [key, ...(state.set.substitutionGroups.get(key) ?? [])]
    .filter((member) => state.set.elements.get(member)?.node.abstract !== true)
    .map((member) => {
      const { namespace, local } = splitClarkName(member);
      return {
        type: state.resolve.element(member),
        namespace,
        xmlName: local,
        kind: kindOf(state, namespace, local),
      };
    });
}

/**
 * The members of an ordered union for a choice whose branches are all
 * elements (or choices of elements); `undefined` when a branch is not.
 */
export function choiceMembers(
  state: GeneratorState,
  particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
  context: Context,
  groups: ReadonlySet<string>,
): UnionMember[] | undefined {
  switch (particle.kind) {
    case "element":
      return elementMembers(state, particle, context);
    case "choice": {
      const members: UnionMember[] = [];
      for (const child of particle.particles) {
        const inner = choiceMembers(state, child, context, groups);
        if (inner === undefined) {
          return undefined;
        }
        members.push(...inner.filter((member) => !hasMember(members, member)));
      }
      return members;
    }
    case "group": {
      const key =
        particle.ref === undefined
          ? undefined
          : state.set.resolveQName(particle.ref, context.document);
      const group = key === undefined ? undefined : state.set.groups.get(key);
      if (key === undefined || group?.node.particle === undefined || groups.has(key)) {
        return undefined;
      }
      return choiceMembers(
        state,
        group.node.particle,
        { ...context, document: group.document },
        new Set([...groups, key]),
      );
    }
    default:
      return undefined;
  }
}

/** A declaration for a local element in an ordered union: its content plus `kind`. */
function ensureWrapper(
  state: GeneratorState,
  node: Element,
  namespace: string | undefined,
  context: Context,
): string {
  const existing = state.wrappers.get(node);
  if (existing !== undefined) {
    return existing;
  }
  const local = node.name ?? "";
  const name = state.reserve(`${context.owner}${pascalCase(local)}`, "Element");
  state.wrappers.set(node, name);
  const decl = state.addDecl<ObjectDecl>({
    seq: state.decls.length,
    form: "object",
    name,
    order: context.order,
    doc: documentationOf(node.annotation),
    props: [kindProp(state, namespace, local)],
    ...wrapperXsd(state),
  });
  if (namespace !== undefined) {
    decl.namespace = namespace;
    state.prefixFor(namespace, context.document);
  }
  const content = state.resolve.elementContent(node, {
    ...context,
    label: `${context.label} > element "${local}"`,
    owner: name,
  });
  if (content.extends !== undefined) {
    decl.extends = content.extends;
  }
  decl.props.push(...content.props);
  return name;
}

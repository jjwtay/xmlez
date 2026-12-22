/** Members of ordered unions: the elements of a repeated choice. */

import type {
  AllParticle,
  Element,
  GroupParticle,
  NestedParticle,
  TypeDefParticle,
} from "@xmlez/xsd";
import type { Context, UnionMember } from "./decl.js";
import { globalMember, localMember } from "./member-types.js";
import { withMembers } from "./props.js";
import type { GeneratorState } from "./state.js";

/** Union members for one element particle: a local element's wrapper, or a global element and its substitutes. */
export function elementMembers(
  state: GeneratorState,
  node: Element,
  context: Context,
): UnionMember[] {
  if (node.ref === undefined) {
    const form = node.form ?? context.document.schema.elementFormDefault;
    const namespace = form === "qualified" ? context.document.targetNamespace : undefined;
    return [localMember(state, node, namespace, context)];
  }
  const key = state.set.resolveQName(node.ref, context.document);
  if (key === undefined || !state.set.elements.has(key)) {
    state.warn(context, `element "${node.ref}" could not be resolved and is omitted`);
    return [];
  }
  return [key, ...(state.set.substitutionGroups.get(key) ?? [])]
    .filter((member) => state.set.elements.get(member)?.node.abstract !== true)
    .map((member) => globalMember(state, member));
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
      let members: UnionMember[] = [];
      for (const child of particle.particles) {
        const inner = choiceMembers(state, child, context, groups);
        if (inner === undefined) {
          return undefined;
        }
        members = withMembers(members, inner);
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

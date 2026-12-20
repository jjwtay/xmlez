/** The kinds that tell the elements of a union apart: their values, properties and collisions. */

import { clarkName } from "@xmlez/xsd";
import type { Context, Prop } from "./decl.js";
import type { GeneratorState } from "./state.js";

/**
 * The kind of an element: its `kindNames` entry, or its local name, after its
 * namespace's `kindPrefixes` entry when there is one.
 */
export function kindOf(
  state: GeneratorState,
  namespace: string | undefined,
  local: string,
): string {
  const renamed = state.kindNames.get(clarkName(namespace, local));
  if (renamed !== undefined) {
    return renamed;
  }
  const prefix = namespace === undefined ? undefined : state.kindPrefixes.get(namespace);
  return prefix === undefined ? local : `${prefix}:${local}`;
}

/** The `kind` property of an element's declaration; it keeps the element's name for the tag. */
export function kindProp(
  state: GeneratorState,
  namespace: string | undefined,
  local: string,
): Prop {
  return {
    name: "kind",
    tag: "kind",
    xmlName: local,
    type: JSON.stringify(kindOf(state, namespace, local)),
    optional: false,
    array: false,
  };
}

/**
 * Warns about members of a union property that share a kind: a builder could
 * not tell them apart. Each pair of elements is reported once, where it is
 * first found.
 */
export function warnSharedKinds(state: GeneratorState, prop: Prop, context: Context): void {
  const members = prop.members ?? [];
  members.forEach((member, index) => {
    const name = clarkName(member.namespace, member.xmlName);
    for (const earlier of members.slice(0, index)) {
      const earlierName = clarkName(earlier.namespace, earlier.xmlName);
      const pair = `${earlierName} ${name}`;
      if (earlier.kind !== member.kind || state.warnedKinds.has(pair)) {
        continue;
      }
      state.warnedKinds.add(pair);
      state.warn(
        context,
        `elements ${earlierName} and ${name} of the union "${prop.name}" share the kind ` +
          `${JSON.stringify(member.kind)}; give them different kinds with kindPrefixes or kindNames`,
      );
    }
  });
}

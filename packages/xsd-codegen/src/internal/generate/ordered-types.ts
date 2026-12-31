/** The types that the option `ordered` names, and the problems of those it cannot order. */

import type { ComplexType, SchemaSet } from "@xmlez/xsd";
import { contentOrderOf } from "./content-order.js";
import { type NamedType, originalOf, typeNamed } from "./named-types.js";
import { orderedContentOf } from "./ordered-parts.js";
import type { GeneratorState } from "./state.js";

/** Stands for every type that loses an order. */
export const EVERY = "*";

/** Why a type that is named cannot be ordered. */
export type OrderProblem =
  | {
      /** The order is lost in a base type, which is not named. */
      readonly kind: "base";
      readonly name: string;
      readonly base: string;
      /** Whether the type or one of its base types loses an order without the option. */
      readonly losesOrder: boolean;
    }
  | {
      /** An `xs:any` is part of the order, or there is no order to keep. */
      readonly kind: "wildcard" | "nothing";
      readonly name: string;
    };

export const noOrderMessage = (name: string): string =>
  `ordered: "${name}" has no order to keep: the generated types keep it already`;

/** The types with these names. Throws for a name that no type has. */
export function typesNamed(set: SchemaSet, names: readonly string[]): readonly NamedType[] {
  return names
    .filter((name) => name !== EVERY)
    .map((name) => {
      const type = typeNamed(set, name, "ordered");
      if (type === undefined) {
        throw new Error(noOrderMessage(name));
      }
      return type;
    });
}

/**
 * The types to order: those that are named, with what `xs:redefine` made them
 * from, and all that lose an order for `*`.
 */
export function typesToOrder(
  set: SchemaSet,
  names: readonly string[],
  named: readonly NamedType[],
  originals: ReadonlySet<string>,
  losesOrder: ReadonlySet<ComplexType>,
): ReadonlySet<ComplexType> {
  const result = new Set<ComplexType>(names.includes(EVERY) ? losesOrder : []);
  const add = (type: Pick<NamedType, "node" | "document">): void => {
    if (result.has(type.node)) {
      return;
    }
    result.add(type.node);
    const original = originalOf(set, type, originals);
    if (original !== undefined) {
      add(original);
    }
  };
  named.forEach(add);
  return result;
}

/**
 * The first type that is named without effect, if there is one: `losesOrder`
 * has the types that lose an order without the option.
 */
export function orderProblem(
  state: GeneratorState,
  named: readonly NamedType[],
  losesOrder: ReadonlySet<ComplexType>,
): OrderProblem | undefined {
  for (const { name, node, document } of named) {
    const bases = contentOrderOf(state, node, document).levels.filter(
      (level) => level.node !== node && losesOrder.has(level.node),
    );
    const base =
      state.baseToName.get(node) ??
      (losesOrder.has(node)
        ? undefined
        : bases.findLast((level) => !state.ordered.has(level.node))?.key);
    if (base !== undefined) {
      return { kind: "base", name, base, losesOrder: losesOrder.has(node) || bases.length > 0 };
    }
    if (!losesOrder.has(node)) {
      if (bases.length === 0) {
        return { kind: "nothing", name };
      }
    } else if (
      state.losesOrder.has(node) &&
      orderedContentOf(state, node, document)?.parts.length === 0
    ) {
      return { kind: "wildcard", name };
    }
  }
  return undefined;
}

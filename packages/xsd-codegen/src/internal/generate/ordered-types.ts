/** The types that the option `ordered` names, and the problems of those it cannot order. */

import type { ComplexType, SchemaDocument, SchemaSet } from "@xmlez/xsd";
import { contentOrderOf } from "./content-order.js";
import { orderedContentOf } from "./ordered-parts.js";
import type { GeneratorState } from "./state.js";

/** Stands for every type that loses an order. */
export const EVERY = "*";

interface NamedType {
  readonly name: string;
  readonly node: ComplexType;
  readonly document: SchemaDocument;
}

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

function typeNamed(set: SchemaSet, name: string): NamedType {
  const type = set.types.get(name);
  if (type !== undefined) {
    if (type.node.kind === "simpleType") {
      throw new Error(noOrderMessage(name));
    }
    return { name, node: type.node, document: type.document };
  }
  const element = set.elements.get(name);
  if (element === undefined) {
    throw new Error(`ordered: the schema has no type "${name}"`);
  }
  const { node, document } = element;
  if (node.typeDefinition?.kind === "complexType") {
    return { name, node: node.typeDefinition, document };
  }
  const key = node.type === undefined ? undefined : set.resolveQName(node.type, document);
  throw new Error(
    `ordered: element "${name}" has no type of its own${key === undefined ? "" : `; name its type "${key}"`}`,
  );
}

/** The types with these names. Throws for a name that no type has. */
export function typesNamed(set: SchemaSet, names: readonly string[]): readonly NamedType[] {
  return names.filter((name) => name !== EVERY).map((name) => typeNamed(set, name));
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
  const add = (node: ComplexType, document: SchemaDocument): void => {
    if (result.has(node)) {
      return;
    }
    result.add(node);
    const base = node.content?.derivation.base;
    const key = base === undefined ? undefined : set.resolveQName(base, document);
    const original = key !== undefined && originals.has(key) ? set.types.get(key) : undefined;
    if (original?.node.kind === "complexType") {
      add(original.node, original.document);
    }
  };
  named.forEach(({ node, document }) => add(node, document));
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

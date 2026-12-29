/** Which elements of an ordered type go into an array together, so that their order is kept. */

import type { ComplexType, SchemaDocument } from "@xmlez/xsd";
import { type ContentOrder, contentOrderOf } from "./content-order.js";
import { hasMixedContent } from "./mixed-content.js";
import type { GeneratorState } from "./state.js";

/** Steps that one array reads, by their index in the content with that of the base types. */
type Part = ReadonlySet<number>;

/** How the content of a type is read, when that is not by a property for each element. */
export interface OrderedContent {
  readonly order: ContentOrder;
  readonly parts: readonly Part[];
  /**
   * Whether the type has properties for the content of its base types too, and
   * does not extend them: an array holds elements of both, or cannot be kept.
   */
  readonly isStandalone: boolean;
}

/** What can come before what in the first steps of a content. */
interface Relation {
  readonly size: number;
  /** For each step, those that can come after it. */
  readonly after: readonly ReadonlySet<number>[];
  /** For each step, itself and those that have an element of it. */
  readonly shared: readonly ReadonlySet<number>[];
  readonly isWildcard: (step: number) => boolean;
  /** Whether a step can be in an array: not a wildcard, or in mixed content, which has an array already. */
  readonly isFixed: (step: number) => boolean;
}

function relationOf(state: GeneratorState, order: ContentOrder, size: number): Relation {
  const { steps, precedences, levels } = order;
  const after = steps.slice(0, size).map(() => new Set<number>());
  for (const { before: first, after: second } of precedences) {
    for (let a = first[0]; a < Math.min(first[1], size); a++) {
      for (let b = second[0]; b < Math.min(second[1], size); b++) {
        after[a]?.add(b);
      }
    }
  }
  const byElement = new Map<string, number[]>();
  for (const [index, { elements }] of steps.slice(0, size).entries()) {
    for (const element of elements) {
      const places = byElement.get(element) ?? [];
      places.push(index);
      byElement.set(element, places);
    }
  }
  const shared = steps
    .slice(0, size)
    .map(
      ({ elements }, index) =>
        new Set([index, ...elements.flatMap((element) => byElement.get(element) ?? [])]),
    );
  const mixed = new Set(
    levels.flatMap(({ node, document, start }, level) =>
      hasMixedContent(state, node, document)
        ? steps.map((_, index) => index).slice(start, levels[level + 1]?.start)
        : [],
    ),
  );
  const isWildcard = (step: number): boolean => steps[step]?.names === undefined;
  return {
    size,
    after,
    shared,
    isWildcard,
    isFixed: (step) => isWildcard(step) || mixed.has(step),
  };
}

/** Adds what has to be in the array too: other places of its elements, and all that lies between. */
function grown(relation: Relation, part: Iterable<number>): Set<number> {
  const result = new Set<number>();
  const added = [...part];
  /** Steps that can come after, and before, one in the array. */
  const [later, earlier] = [new Set<number>(), new Set<number>()];
  for (let step = added.pop(); step !== undefined; step = added.pop()) {
    if (result.has(step)) {
      continue;
    }
    result.add(step);
    added.push(...(relation.shared[step] ?? []));
    for (const other of relation.after[step] ?? []) {
      later.add(other);
    }
    for (const [other, after] of relation.after.entries()) {
      if (after.has(step)) {
        earlier.add(other);
      }
    }
    added.push(...[...later].filter((other) => earlier.has(other) && !result.has(other)));
  }
  return result;
}

const overlaps = (a: Part, b: Part): boolean => [...a].some((step) => b.has(step));
const isWithin = (a: Part, b: Part): boolean => [...a].every((step) => b.has(step));

/** Makes one part of those that overlap. */
function joined(relation: Relation, parts: readonly Part[]): Part[] {
  const result: Part[] = [];
  for (const part of parts) {
    let whole = grown(relation, part);
    for (;;) {
      const index = result.findIndex((other) => overlaps(other, whole));
      if (index === -1) {
        break;
      }
      whole = grown(relation, [
        ...whole,
        ...result.splice(index, 1).flatMap((other) => [...other]),
      ]);
    }
    result.push(whole);
  }
  return result;
}

/** The groups of `nodes` that can be reached from each other. */
function cycles(
  nodes: readonly number[],
  next: (node: number) => Iterable<number>,
): readonly Part[] {
  const allowed = new Set(nodes);
  const reach = (start: number, step: (node: number) => Iterable<number>): Set<number> => {
    const seen = new Set<number>();
    const open = [start];
    for (let node = open.pop(); node !== undefined; node = open.pop()) {
      if (allowed.has(node) && !seen.has(node)) {
        seen.add(node);
        open.push(...step(node));
      }
    }
    return seen;
  };
  const previous = new Map<number, number[]>();
  for (const node of nodes) {
    for (const other of next(node)) {
      previous.set(other, [...(previous.get(other) ?? []), node]);
    }
  }
  const done = new Set<number>();
  const result: Part[] = [];
  for (const node of nodes) {
    if (!done.has(node)) {
      const before = reach(node, (other) => previous.get(other) ?? []);
      const group = new Set([...reach(node, next)].filter((other) => before.has(other)));
      group.forEach((other) => done.add(other));
      result.push(group);
    }
  }
  return result;
}

/** Whether a part needs an array: no single property reads its elements in their order. */
function needsArray({ steps }: ContentOrder, relation: Relation, part: Part): boolean {
  const elements = new Set([...part].flatMap((step) => steps[step]?.elements ?? []));
  if (elements.size < 2) {
    return false;
  }
  const [first = 0] = part;
  // An element in several places, or a reference to a group, is one property.
  return (
    !isWithin(part, relation.shared[first] ?? new Set()) ||
    (part.size > 1 && [...part].some((step) => (steps[step]?.nodes.length ?? 0) > 1))
  );
}

const canBeArray = (relation: Relation, part: Part): boolean =>
  ![...part].some((step) => relation.isFixed(step));

/**
 * The parts whose order separate properties lose, whatever their order is: the
 * places of the elements form a circle. Where an `xs:any` is in between, the
 * repeated sequences in it can still be parts.
 */
function lostParts(order: ContentOrder, relation: Relation): readonly Part[] {
  const elements = order.steps
    .map((_, step) => step)
    .slice(0, relation.size)
    .filter((step) => !relation.isWildcard(step));
  const circles = cycles(elements, (step) => [
    ...(relation.shared[step] ?? []),
    ...(relation.after[step] ?? []),
  ]).map((part) => grown(relation, part));
  return joined(
    relation,
    circles.flatMap((circle) => {
      if (canBeArray(relation, circle)) {
        return needsArray(order, relation, circle) ? [circle] : [];
      }
      const inner = [...circle].filter((step) => !relation.isFixed(step));
      return cycles(inner, (step) =>
        [...(relation.after[step] ?? [])].filter((other) => relation.after[other]?.has(step)),
      )
        .map((part) => grown(relation, part))
        .filter((part) => canBeArray(relation, part) && needsArray(order, relation, part));
    }),
  );
}

/**
 * The base type that has to be ordered for an extension to be: the extension
 * repeats an element of the part that is lost there.
 */
function baseToName(
  state: GeneratorState,
  order: ContentOrder,
  own: Part,
  inherited: readonly Part[],
  whole: Relation,
): string | undefined {
  const repeated = new Set([...own].flatMap((step) => [...(whole.shared[step] ?? [])]));
  return order.levels.slice(0, -1).find(({ node }, level) => {
    if (state.ordered.has(node)) {
      return false;
    }
    const relation = relationOf(state, order, order.levels[level + 1]?.start ?? 0);
    return lostParts(order, relation).some(
      (part) => overlaps(part, repeated) && !inherited.some((other) => isWithin(part, other)),
    );
  })?.key;
}

/**
 * How the content of a type is read when it, or a type that it extends, is
 * ordered; `undefined` when that changes nothing for its own content.
 */
export function orderedContentOf(
  state: GeneratorState,
  node: ComplexType,
  document: SchemaDocument,
): OrderedContent | undefined {
  if (state.ordered.size === 0 || hasMixedContent(state, node, document)) {
    return undefined;
  }
  const order = contentOrderOf(state, node, document);
  let content: OrderedContent | undefined;
  let inherited: readonly Part[] = [];
  for (const [index, level] of order.levels.entries()) {
    const relation = relationOf(state, order, order.levels[index + 1]?.start ?? order.steps.length);
    const isOwn = (step: number): boolean => step >= level.start;
    const own = new Set([...relation.after.keys()].filter(isOwn));
    const isNamed = state.ordered.has(level.node);
    const isMixed = (part: Part): boolean => [...part].some(isOwn) && ![...part].every(isOwn);
    // An array of a base type grows when this type repeats an element of it.
    let parts = joined(relation, inherited);
    if (isNamed) {
      const base = baseToName(state, order, own, inherited, relation);
      if (base !== undefined && level.node === node) {
        state.baseToName.set(node, base);
      }
      const all = joined(relation, [...inherited, ...lostParts(order, relation)]);
      // What only the base type loses is left to it, unless this type cannot extend it.
      parts = all.some(isMixed)
        ? all
        : all.filter(
            (part) => [...part].some(isOwn) || inherited.some((other) => overlaps(other, part)),
          );
    }
    const kept = parts.filter((part) => canBeArray(relation, part));
    const isStandalone =
      kept.some(
        (part) =>
          isMixed(part) ||
          (![...part].some(isOwn) && !inherited.some((other) => isWithin(part, other))),
      ) || inherited.some((part) => !kept.some((other) => isWithin(part, other)));
    content =
      isStandalone || isNamed || kept.some((part) => [...part].some(isOwn))
        ? { order, parts: kept, isStandalone }
        : undefined;
    inherited = kept;
  }
  return content;
}

/** The arrays of ordered types: which elements each reads, and the order of the properties beside them. */

import { type ComplexType, type Element, type SchemaDocument, splitClarkName } from "@xmlez/xsd";
import {
  type ContentOrder,
  type ElementNode,
  type Particle,
  type Step,
  elementStep,
  groupContent,
  placesOf,
} from "./content-order.js";
import type { Context, OrderedArray, Prop, UnionMember } from "./decl.js";
import { warnSharedKinds } from "./kinds.js";
import { particleOf } from "./mixed-content.js";
import { occursOf } from "./occurs.js";
import type { OrderedContent } from "./ordered-parts.js";
import { addProp, withMembers } from "./props.js";
import type { GeneratorState } from "./state.js";
import { elementMembers } from "./unions.js";

/** A type whose content another type has too, with its own context. */
export interface ContentLevel {
  readonly node: ComplexType;
  readonly context: Context;
}

/** The context of each type whose content an ordered type has; the last is the type itself. */
export function levelsOf(
  state: GeneratorState,
  { levels }: ContentOrder,
  context: Context,
): readonly ContentLevel[] {
  return levels.map(({ node, document, key }, index) => ({
    node,
    context:
      key === undefined || index === levels.length - 1
        ? context
        : {
            document,
            label: `complexType "${splitClarkName(key).local}"`,
            owner: state.typeNames.get(key) ?? context.owner,
            order: state.orderOf(node),
          },
  }));
}

/** How many of the elements have to occur at least, in what a particle allows. */
function leastOf(
  state: GeneratorState,
  particle: Particle,
  document: SchemaDocument,
  elements: ReadonlySet<Element>,
  groups: ReadonlySet<string>,
): number {
  const { min } = occursOf(particle);
  const least = (child: Particle): number => leastOf(state, child, document, elements, groups);
  switch (particle.kind) {
    case "any":
      return 0;
    case "element":
      return elements.has(particle) ? min : 0;
    case "sequence":
    case "all":
      return min * particle.particles.reduce((sum, child) => sum + least(child), 0);
    case "choice":
      return particle.particles.length === 0 ? 0 : min * Math.min(...particle.particles.map(least));
    case "group": {
      const group = groupContent(state, particle, document, groups);
      return group === undefined
        ? 0
        : min * leastOf(state, group.particle, group.document, elements, group.groups);
    }
  }
}

/** The arrays for the content of a type, by the elements of the schema that they read. */
export function arraysOf(
  state: GeneratorState,
  { order, parts }: OrderedContent,
  levels: readonly ContentLevel[],
): ReadonlyMap<Element, OrderedArray> {
  const arrays = new Map<Element, OrderedArray>();
  for (const part of parts) {
    const nodes = [...part]
      .toSorted((a, b) => a - b)
      .flatMap((step) => {
        const level = order.levels.findLastIndex(({ start }) => start <= step);
        const context = levels[level]?.context;
        return context === undefined
          ? []
          : (order.steps[step]?.nodes ?? []).map(({ node, document }: ElementNode) => ({
              node,
              context: { ...context, document },
            }));
      });
    const elements = new Set(nodes.map(({ node }) => node));
    const least = levels.reduce((sum, { node, context }) => {
      const particle = particleOf(node);
      return particle === undefined
        ? sum
        : sum + leastOf(state, particle, context.document, elements, new Set());
    }, 0);
    const array: OrderedArray = { nodes, optional: least === 0, isAdded: false };
    elements.forEach((node) => arrays.set(node, array));
  }
  return arrays;
}

/** Whether arrays read elements of a particle. */
export function isInArray(
  state: GeneratorState,
  particle: Particle,
  document: SchemaDocument,
  arrays: ReadonlyMap<Element, OrderedArray>,
  groups: ReadonlySet<string>,
): boolean {
  switch (particle.kind) {
    case "any":
      return false;
    case "element":
      return arrays.has(particle);
    case "group": {
      const group = groupContent(state, particle, document, groups);
      return (
        group !== undefined &&
        isInArray(state, group.particle, group.document, arrays, group.groups)
      );
    }
    default:
      return particle.particles.some((child) => isInArray(state, child, document, arrays, groups));
  }
}

/** Whether one property reads everything in a particle, so that no order can be lost. */
export function isOneProperty(
  state: GeneratorState,
  particle: Particle,
  document: SchemaDocument,
  groups: ReadonlySet<string>,
): boolean {
  const steps = (inner: Particle, home: SchemaDocument, seen: ReadonlySet<string>): Step[] => {
    switch (inner.kind) {
      case "any":
        return [{ names: undefined, elements: [], nodes: [] }];
      case "element": {
        const step = elementStep(state, inner, home);
        return step === undefined ? [] : [step];
      }
      case "group": {
        const group = groupContent(state, inner, home, seen);
        return group === undefined ? [] : steps(group.particle, group.document, group.groups);
      }
      default:
        return inner.particles.flatMap((child) => steps(child, home, seen));
    }
  };
  const [first, ...others] = steps(particle, document, groups);
  const elements = new Set(first?.elements);
  return others.every((step) => step.elements.some((element) => elements.has(element)));
}

/** Adds the array for all of its elements, at the first of them. */
export function addArray(
  state: GeneratorState,
  array: OrderedArray,
  context: Context,
  props: Prop[],
): void {
  if (array.isAdded) {
    return;
  }
  array.isAdded = true;
  const members = array.nodes.reduce<UnionMember[]>(
    (all, { node, context: own }) => withMembers(all, elementMembers(state, node, own)),
    [],
  );
  const { optional } = array;
  const union: Prop = { name: "items", tag: "element", type: "", members, optional, array: true };
  warnSharedKinds(state, addProp(props, union), context);
}

/**
 * The properties in an order in which the schema allows their elements, as far
 * as there is one: the other branch of a choice can have to come before an
 * array that starts with the first.
 */
export function inSchemaOrder(
  props: readonly Prop[],
  { steps, precedences }: ContentOrder,
): Prop[] {
  const places = placesOf(steps, props);
  const later = props.map(() => new Set<number>());
  for (const { before, after } of precedences) {
    for (const first of places.slice(...before)) {
      for (const second of places.slice(...after)) {
        if (first !== undefined && second !== undefined && first !== second) {
          later[first]?.add(second);
        }
      }
    }
  }
  const left = new Set(props.keys());
  const result: Prop[] = [];
  while (left.size > 0) {
    const isFree = (place: number): boolean =>
      ![...left].some((other) => later[other]?.has(place) && !later[place]?.has(other));
    const [first = 0] = left;
    const next = [...left].find(isFree) ?? first;
    left.delete(next);
    result.push(...props.slice(next, next + 1));
  }
  return result;
}

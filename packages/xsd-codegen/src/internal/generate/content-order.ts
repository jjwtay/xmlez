/** Which elements and wildcards of a type's content can come before which others in a document. */

import {
  type AllParticle,
  type ComplexType,
  type Element,
  type GroupParticle,
  type NestedParticle,
  type SchemaDocument,
  type TypeDefParticle,
  clarkName,
} from "@xmlez/xsd";
import { type Occurs, occursOf, times } from "./occurs.js";
import type { GeneratorState } from "./state.js";

type Particle = TypeDefParticle | GroupParticle | NestedParticle | AllParticle;

/** Something that one property reads: an element, a repeated choice of elements, or a wildcard. */
export interface Step {
  /** The names that the schema has here, as Clark names; `undefined` for a wildcard. */
  readonly names: readonly string[] | undefined;
  /** The elements that can be here: with the substitutes, and without abstract elements. */
  readonly elements: readonly string[];
}

/** Steps that can come before others. Both are ranges in the list of steps, without their ends. */
export interface Precedence {
  readonly before: readonly [start: number, end: number];
  readonly after: readonly [start: number, end: number];
  /** What makes them do so when it is a repetition: of a sequence, or of a choice between them. */
  readonly repeated: "sequence" | "choice" | undefined;
}

export interface ContentOrder {
  /** In the order of the schema, those of base types first. */
  readonly steps: Step[];
  readonly precedences: Precedence[];
  /** Where the steps of each type start: the most distant base type first, the type itself last. */
  readonly starts: number[];
}

/** An element's step, or `undefined` for an element that gets no property. */
function elementStep(
  state: GeneratorState,
  node: Element,
  document: SchemaDocument,
): Step | undefined {
  if (node.ref === undefined) {
    const form = node.form ?? document.schema.elementFormDefault;
    const key = clarkName(
      form === "qualified" ? document.targetNamespace : undefined,
      node.name ?? "",
    );
    return { names: [key], elements: [key] };
  }
  const key = state.set.resolveQName(node.ref, document);
  if (key === undefined) {
    return undefined;
  }
  const elements = [key, ...(state.set.substitutionGroups.get(key) ?? [])].filter((member) => {
    const element = state.set.elements.get(member);
    return element !== undefined && element.node.abstract !== true;
  });
  return elements.length === 0 ? undefined : { names: [key], elements };
}

/** The particle of a group that is referred to, unless it is missing or inside of itself. */
function groupContent(
  state: GeneratorState,
  particle: Extract<Particle, { readonly kind: "group" }>,
  document: SchemaDocument,
  groups: ReadonlySet<string>,
) {
  const key =
    particle.ref === undefined ? undefined : state.set.resolveQName(particle.ref, document);
  const group = key === undefined ? undefined : state.set.groups.get(key);
  return key === undefined || group?.node.particle === undefined || groups.has(key)
    ? undefined
    : {
        particle: group.node.particle,
        document: group.document,
        groups: new Set([...groups, key]),
      };
}

/** The steps of a choice that has only elements at any depth; `undefined` for other particles. */
function onlyElements(
  state: GeneratorState,
  particle: Particle,
  document: SchemaDocument,
  groups: ReadonlySet<string>,
): readonly Step[] | undefined {
  switch (particle.kind) {
    case "element": {
      const step = elementStep(state, particle, document);
      return step === undefined ? [] : [step];
    }
    case "choice": {
      const branches = particle.particles.map((child) =>
        onlyElements(state, child, document, groups),
      );
      return branches.includes(undefined) ? undefined : branches.flatMap((steps) => steps ?? []);
    }
    case "group": {
      const group = groupContent(state, particle, document, groups);
      return group && onlyElements(state, group.particle, group.document, group.groups);
    }
    default:
      return undefined;
  }
}

function addParticle(
  state: GeneratorState,
  particle: Particle,
  outer: Occurs,
  document: SchemaDocument,
  groups: ReadonlySet<string>,
  order: ContentOrder,
): void {
  const { steps, precedences } = order;
  const occurs = times(outer, occursOf(particle));
  const isRepeated = occurs.max > 1;
  switch (particle.kind) {
    case "any":
      steps.push({ names: undefined, elements: [] });
      break;
    case "element": {
      const step = elementStep(state, particle, document);
      if (step !== undefined) {
        steps.push(step);
      }
      break;
    }
    case "group": {
      const group = groupContent(state, particle, document, groups);
      if (group !== undefined) {
        addParticle(state, group.particle, occurs, group.document, group.groups, order);
      }
      break;
    }
    // The elements of an xs:all can come in any order, so none is ever in a
    // wrong place.
    case "all":
      for (const child of particle.particles) {
        addParticle(state, child, occurs, document, groups, order);
      }
      break;
    case "sequence":
    case "choice": {
      // A repeated choice of elements is one array, which keeps their order.
      const union =
        particle.kind === "choice" && isRepeated
          ? onlyElements(state, particle, document, groups)
          : undefined;
      if (union !== undefined) {
        if (union.length > 0) {
          steps.push({
            names: union.flatMap((step) => step.names ?? []),
            elements: union.flatMap((step) => step.elements),
          });
        }
        break;
      }
      const start = steps.length;
      for (const child of particle.particles) {
        const middle = steps.length;
        addParticle(state, child, occurs, document, groups, order);
        const [before, after] = [[start, middle] as const, [middle, steps.length] as const];
        if (isRepeated) {
          precedences.push(
            { before, after, repeated: particle.kind },
            { before: after, after: before, repeated: particle.kind },
          );
        } else if (particle.kind === "sequence") {
          precedences.push({ before, after, repeated: undefined });
        }
      }
      break;
    }
  }
}

/** Adds the content of a type after that of the types it extends. */
function addType(
  state: GeneratorState,
  node: ComplexType,
  document: SchemaDocument,
  order: ContentOrder,
  seen: ReadonlySet<ComplexType>,
): void {
  const content = node.content;
  if (content?.kind === "simpleContent") {
    return;
  }
  if (content?.derivation.kind === "extension") {
    const key = state.set.resolveQName(content.derivation.base, document);
    const base = key === undefined ? undefined : state.set.types.get(key);
    if (base?.node.kind === "complexType" && !seen.has(base.node)) {
      addType(state, base.node, base.document, order, new Set([...seen, base.node]));
    }
  }
  const inherited = order.steps.length;
  order.starts.push(inherited);
  const particle = content === undefined ? node.particle : content.derivation.particle;
  if (particle === undefined) {
    return;
  }
  addParticle(state, particle, { min: 1, max: 1 }, document, new Set(), order);
  // An xs:all that extends another is one xs:all with it.
  if (particle.kind !== "all") {
    order.precedences.push({
      before: [0, inherited],
      after: [inherited, order.steps.length],
      repeated: undefined,
    });
  }
}

/** The order that the schema allows for the content of a type, with that of its base types. */
export function contentOrderOf(
  state: GeneratorState,
  node: ComplexType,
  document: SchemaDocument,
): ContentOrder {
  const order: ContentOrder = { steps: [], precedences: [], starts: [] };
  addType(state, node, document, order, new Set([node]));
  return order;
}

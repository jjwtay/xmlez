/** Where a type's `xs:any` content goes among its elements, and a warning when that loses their order. */

import {
  type AllParticle,
  type ComplexType,
  type Element,
  type GroupParticle,
  type NestedParticle,
  type SchemaDocument,
  type TypeDefParticle,
  clarkName,
  splitClarkName,
} from "@xmlez/xsd";
import type { Context, Prop } from "./decl.js";
import type { GeneratorState } from "./state.js";

type Particle = TypeDefParticle | GroupParticle | NestedParticle | AllParticle;

/** An element or a wildcard of a content model, in the order of the schema. */
interface Step {
  /** The element's Clark name; `undefined` for a wildcard. */
  readonly element: string | undefined;
  /** Whether a wildcard can come before it in a document. */
  readonly follows: boolean;
}

/** Moves the property for wildcards, of which a type has one, behind the properties read so far. */
export function moveWildcardLast(props: Prop[]): void {
  const index = props.findIndex((prop) => prop.tag === "any");
  if (index !== -1) {
    props.push(...props.splice(index, 1));
  }
}

/** The name an element is read by, or `undefined` for one that gets no property. */
function elementKey(
  state: GeneratorState,
  node: Element,
  document: SchemaDocument,
): string | undefined {
  if (node.ref === undefined) {
    const form = node.form ?? document.schema.elementFormDefault;
    return clarkName(form === "qualified" ? document.targetNamespace : undefined, node.name ?? "");
  }
  const key = state.set.resolveQName(node.ref, document);
  const members = key === undefined ? [] : [key, ...(state.set.substitutionGroups.get(key) ?? [])];
  return members.some((member) => {
    const element = state.set.elements.get(member);
    return element !== undefined && element.node.abstract !== true;
  })
    ? key
    : undefined;
}

/** Adds a particle's steps, and returns whether a wildcard can come before what follows it. */
function addSteps(
  state: GeneratorState,
  particle: Particle,
  document: SchemaDocument,
  follows: boolean,
  steps: Step[],
  groups: ReadonlySet<string>,
): boolean {
  const add = (child: Particle, after: boolean): boolean =>
    addSteps(state, child, document, after, steps, groups);
  switch (particle.kind) {
    case "any":
      steps.push({ element: undefined, follows });
      return true;
    case "element": {
      const element = elementKey(state, particle, document);
      if (element !== undefined) {
        steps.push({ element, follows });
      }
      return follows;
    }
    case "sequence":
      return particle.particles.reduce<boolean>((after, child) => add(child, after), follows);
    // The branches of a choice do not follow each other. The particles of an
    // xs:all can, but in any order, so none is ever in a wrong place.
    case "choice":
    case "all":
      return particle.particles.map((child) => add(child, follows)).includes(true) || follows;
    case "group": {
      const key =
        particle.ref === undefined ? undefined : state.set.resolveQName(particle.ref, document);
      const group = key === undefined ? undefined : state.set.groups.get(key);
      return key === undefined || group?.node.particle === undefined || groups.has(key)
        ? follows
        : addSteps(
            state,
            group.node.particle,
            group.document,
            follows,
            steps,
            new Set([...groups, key]),
          );
    }
  }
}

/** Adds the steps of a type's content after those of the types it extends. */
function addTypeSteps(
  state: GeneratorState,
  node: ComplexType,
  document: SchemaDocument,
  steps: Step[],
  seen: ReadonlySet<ComplexType>,
): boolean {
  const content = node.content;
  if (content?.kind === "simpleContent") {
    return false;
  }
  let follows = false;
  if (content?.derivation.kind === "extension") {
    const key = state.set.resolveQName(content.derivation.base, document);
    const base = key === undefined ? undefined : state.set.types.get(key);
    if (base?.node.kind === "complexType" && !seen.has(base.node)) {
      follows = addTypeSteps(state, base.node, base.document, steps, new Set([...seen, base.node]));
    }
  }
  const particle = content === undefined ? node.particle : content.derivation.particle;
  if (particle === undefined) {
    return follows;
  }
  // An xs:all that extends another is one xs:all with it.
  const after = addSteps(
    state,
    particle,
    document,
    follows && particle.kind !== "all",
    steps,
    new Set(),
  );
  return after || follows;
}

/**
 * Warns when an element that can follow a wildcard in a document has its
 * property before the wildcard's, so that it is written before it. An
 * element's property is where the element is first, and the wildcard's is
 * where the last wildcard is, or at the end with `wildcardLast`.
 *
 * What a repeated group loses is not looked at here.
 */
export function warnWildcardOrder(
  state: GeneratorState,
  node: ComplexType,
  wildcardLast: boolean,
  context: Context,
): void {
  const steps: Step[] = [];
  addTypeSteps(state, node, context.document, steps, new Set([node]));
  const lastWildcard = wildcardLast
    ? steps.length
    : steps.findLastIndex((step) => step.element === undefined);
  const early = steps.flatMap(({ element, follows }) =>
    element !== undefined &&
    follows &&
    steps.findIndex((step) => step.element === element) < lastWildcard
      ? [element]
      : [],
  );
  if (early.length > 0) {
    const names = [...new Set(early)].map((key) => `"${splitClarkName(key).local}"`);
    state.warn(
      context,
      `the order of an xs:any and the elements that can follow it is not kept: ${names.join(", ")}`,
    );
  }
}

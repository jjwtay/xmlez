/** Reads content model particles (sequences, choices, groups, elements, wildcards) into properties. */

import {
  type AllParticle,
  type Element,
  type GroupParticle,
  type NestedParticle,
  type TypeDefParticle,
  splitClarkName,
} from "@xmlez/xsd";

import { documentationOf, pascalCase, propertyName } from "../text.js";
import { type Occurs, occursOf, times } from "./occurs.js";
import type { Context, Prop, UnionMember } from "./decl.js";
import { addProp, isInUnion, sameElement, withMembers } from "./props.js";
import { localElementXsd } from "./xsd-element-tags.js";
import { elementValueType } from "./type-refs.js";
import { typedUnion } from "./xsi-type.js";
import { listAware } from "./list-values.js";
import { warnSharedKinds } from "./kinds.js";
import { addArray, isInArray, isOneProperty } from "./ordered-arrays.js";
import { globalMember } from "./member-types.js";
import { choiceMembers, elementMembers } from "./unions.js";
import { moveWildcardLast } from "./wildcards.js";
import type { GeneratorState } from "./state.js";

/**
 * Whether the elements of a repeated choice get an array each: when some of
 * them have a property of their own already, and none is in another union.
 */
function isReadSeparately(union: Prop, props: readonly Prop[]): boolean {
  const shared = props.filter((prop) => sameElement(prop, union));
  return shared.length > 0 && shared.every((prop) => prop.members === undefined);
}

export function readParticle(
  state: GeneratorState,
  particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
  outer: Occurs,
  context: Context,
  props: Prop[],
  groups: ReadonlySet<string>,
): void {
  const occurs = times(outer, occursOf(particle));
  switch (particle.kind) {
    case "sequence":
    case "all":
      for (const child of particle.particles) {
        readParticle(state, child, occurs, context, props, groups);
      }
      break;
    case "choice": {
      const isRepeated =
        occurs.max > 1 &&
        particle.particles.length > 1 &&
        !(
          context.ordered !== undefined &&
          (isInArray(state, particle, context.document, context.ordered, groups) ||
            isOneProperty(state, particle, context.document, groups))
        );
      const members = isRepeated ? choiceMembers(state, particle, context, groups) : undefined;
      // A union needs two members: one alone is read as an ordinary element below.
      if (isRepeated && members?.length !== 1) {
        const union: Prop | undefined = members && {
          name: "items",
          tag: "element",
          type: "",
          members,
          optional: occurs.min === 0,
          array: true,
        };
        if (union !== undefined && !isReadSeparately(union, props)) {
          if (union.members?.length !== 0) {
            warnSharedKinds(state, addProp(props, union), context);
          }
          break;
        }
        // An extension can read the content of its base type again, without diagnostics.
        if (state.quiet === 0 && !state.warnedChoices.has(context.label)) {
          state.warnedChoices.add(context.label);
          const withSequence = particle.particles.some((child) => child.kind === "sequence");
          state.warn(
            context,
            `the order of elements in a repeated choice${withSequence ? " with a sequence" : ""} is not kept`,
          );
        }
      }
      for (const child of particle.particles) {
        readParticle(state, child, { min: 0, max: occurs.max }, context, props, groups);
      }
      break;
    }
    case "group": {
      const key =
        particle.ref === undefined
          ? undefined
          : state.set.resolveQName(particle.ref, context.document);
      const group = key === undefined ? undefined : state.set.groups.get(key);
      if (key === undefined || group === undefined) {
        state.warn(context, `group "${particle.ref ?? ""}" could not be resolved and is omitted`);
      } else if (!groups.has(key) && group.node.particle !== undefined) {
        readParticle(
          state,
          group.node.particle,
          occurs,
          { ...context, document: group.document },
          props,
          new Set([...groups, key]),
        );
      }
      break;
    }
    case "element": {
      const array = context.ordered?.get(particle);
      if (array === undefined) {
        elementParticle(state, particle, occurs, context, props);
      } else {
        addArray(state, array, context, props);
      }
      break;
    }
    case "any":
      if (!props.some((prop) => prop.tag === "any")) {
        state.usesXmlNode = true;
        addProp(props, {
          name: "content",
          tag: "any",
          type: "XmlNode",
          optional: true,
          array: true,
        });
      }
      moveWildcardLast(props);
      break;
  }
}

/** Adds an element's property. One that is in a union needs no type: it is read as a member. */
function elementParticle(
  state: GeneratorState,
  node: Element,
  occurs: Occurs,
  context: Context,
  props: Prop[],
): void {
  const shape = { optional: occurs.min === 0, array: occurs.max > 1 };
  const doc = documentationOf(node.annotation);
  if (node.ref === undefined) {
    const local = node.name ?? "";
    const form = node.form ?? context.document.schema.elementFormDefault;
    const namespace = form === "qualified" ? context.document.targetNamespace : undefined;
    if (namespace !== undefined) {
      state.prefixFor(namespace, context.document);
    }
    addProp(props, {
      name: propertyName(local),
      tag: "element",
      xmlName: local,
      namespace,
      ...(isInUnion(props, { namespace, xmlName: local })
        ? { type: "" }
        : (typedUnion(state, node, context) ??
          listAware(
            state,
            node,
            context,
            shape.array,
            elementValueType(state, node, context, `${context.owner}${pascalCase(local)}`),
          ))),
      ...shape,
      nillable: node.nillable === true,
      occurs,
      defaultValue: node.default,
      fixedValue: node.fixed,
      doc,
      xsd: localElementXsd(state, node, context),
    });
    return;
  }
  const key = state.set.resolveQName(node.ref, context.document);
  const global = key === undefined ? undefined : state.set.elements.get(key);
  if (key === undefined || global === undefined) {
    state.warn(context, `element "${node.ref}" could not be resolved and is omitted`);
    return;
  }
  const members = [key, ...(state.set.substitutionGroups.get(key) ?? [])].filter(
    (member) => state.set.elements.get(member)?.node.abstract !== true,
  );
  const openGroup = state.openGroups && global.node.abstract === true;
  const [only] = members;
  if (only === undefined) {
    return;
  }
  // One element can appear here: the referenced one, or the only member of an
  // abstract head's substitution group. It is read by its own name; a union
  // of one type would be read as an element named after the property.
  const single = members.length === 1 ? state.set.elements.get(only) : undefined;
  const { namespace, local } = splitClarkName(single === undefined ? key : only);
  if (namespace !== undefined) {
    state.prefixFor(namespace, context.document);
  }
  if (single !== undefined) {
    const globalContext = { ...context, document: single.document };
    addProp(props, {
      name: propertyName(local),
      tag: "element",
      xmlName: local,
      namespace,
      ...(single.node.typeDefinition?.kind === "complexType" ||
      isInUnion(props, { namespace, xmlName: local })
        ? { type: state.resolve.element(only) }
        : listAware(
            state,
            single.node,
            globalContext,
            shape.array,
            elementValueType(state, single.node, globalContext, pascalCase(local)),
          )),
      ...shape,
      openGroup,
      nillable: single.node.nillable === true,
      occurs,
      defaultValue: single.node.default,
      fixedValue: single.node.fixed,
      doc: doc ?? documentationOf(single.node.annotation),
    });
    return;
  }
  const union: Prop = {
    name: propertyName(local),
    tag: "element",
    type: "",
    members: members.map((member) => globalMember(state, member)),
    ...shape,
    openGroup,
    occurs,
    doc,
  };
  warnSharedKinds(state, addProp(props, union), context);
}

/** The members for every element anywhere in a content model (mixed content). */
export function allMembers(
  state: GeneratorState,
  particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
  context: Context,
  props: Prop[],
  groups: ReadonlySet<string>,
): UnionMember[] {
  switch (particle.kind) {
    case "element":
      return elementMembers(state, particle, context);
    case "sequence":
    case "choice":
    case "all": {
      let members: UnionMember[] = [];
      for (const child of particle.particles) {
        members = withMembers(members, allMembers(state, child, context, props, groups));
      }
      return members;
    }
    case "group": {
      const key =
        particle.ref === undefined
          ? undefined
          : state.set.resolveQName(particle.ref, context.document);
      const group = key === undefined ? undefined : state.set.groups.get(key);
      if (key === undefined || group === undefined) {
        state.warn(context, `group "${particle.ref ?? ""}" could not be resolved and is omitted`);
        return [];
      }
      return group.node.particle === undefined || groups.has(key)
        ? []
        : allMembers(
            state,
            group.node.particle,
            { ...context, document: group.document },
            props,
            new Set([...groups, key]),
          );
    }
    case "any":
      readParticle(
        state,
        particle,
        { min: 0, max: Number.POSITIVE_INFINITY },
        context,
        props,
        groups,
      );
      return [];
  }
}

/** Helpers for lists of properties: adding, merging and comparing them. */

import { clarkName } from "@xmlez/xsd";
import type { Prop, Typed, UnionMember } from "./decl.js";

/** Identifies an attribute by namespace and name, for prohibitions. */
export function attributeKey(namespace: string | undefined, xmlName: string): string {
  return clarkName(namespace, xmlName);
}

export function sameAttribute(a: Prop, b: Prop): boolean {
  return a.tag === b.tag && a.xmlName === b.xmlName && a.namespace === b.namespace;
}

/** The members of a union with those of another one. An element that is nillable in one of them is in the result. */
export function withMembers(
  members: readonly UnionMember[],
  others: readonly UnionMember[],
): UnionMember[] {
  return [
    ...members.map((member) => {
      const nilType = member.nilType ?? memberOf(others, member)?.nilType;
      return {
        ...member,
        nillable: member.nillable || memberOf(others, member)?.nillable === true,
        ...(nilType === undefined ? {} : { nilType }),
      };
    }),
    ...others.filter((other) => !hasMember(members, other)),
  ];
}

/** The elements a property reads: its own, or the members of its union. */
function elementsOf(prop: Prop): readonly Pick<UnionMember, "namespace" | "xmlName">[] {
  if (prop.tag !== "element") {
    return [];
  }
  return prop.members ?? [{ namespace: prop.namespace, xmlName: prop.xmlName ?? "" }];
}

/** Whether two properties read the same element, on its own or in a union. */
export function sameElement(a: Prop, b: Prop): boolean {
  const others = elementsOf(b);
  return elementsOf(a).some((element) => hasMember(others, element));
}

/**
 * One array for what two properties read, which share an element. It is a union
 * when one of them is: that has the shared element as a member already.
 */
export function mergedProp(first: Prop, second: Prop): Prop {
  const occurrences = {
    array: true,
    optional: first.optional && second.optional,
    occurs:
      first.occurs === undefined || second.occurs === undefined
        ? undefined
        : { min: first.occurs.min + second.occurs.min, max: first.occurs.max + second.occurs.max },
  };
  const [union, other] = first.members === undefined ? [second, first] : [first, second];
  if (union.members !== undefined) {
    const members = withMembers(union.members, other.members ?? []).map((member) =>
      // An element on its own can be nillable where the union's is not.
      other.nillable === true && hasMember(elementsOf(other), member)
        ? { ...member, nillable: true }
        : member,
    );
    return { ...union, ...occurrences, members };
  }
  return {
    ...first,
    ...occurrences,
    nillable: first.nillable === true || second.nillable === true,
    // Repeated lists would be arrays of arrays: read each as one string.
    ...(first.tokens === true ? { tokens: false, type: "string", simple: undefined } : {}),
  };
}

/** Whether a union has the element as a member. */
export function isInUnion(
  props: readonly Prop[],
  element: Pick<UnionMember, "namespace" | "xmlName">,
): boolean {
  return props.some((prop) => prop.members !== undefined && hasMember(prop.members, element));
}

/** The property's name, or another one when a property has it already. */
export function freeName(props: readonly Prop[], { name: wanted, tag }: Prop): string {
  const suffix = {
    kind: "Value",
    type: "Type",
    nil: "Nil",
    attribute: "Attribute",
    text: "Text",
    element: "Element",
    any: "Nodes",
    anyAttribute: "Attributes",
  }[tag];
  const base = wanted === "kind" && tag !== "kind" ? "kindValue" : wanted;
  let name = props.some((other) => other.name === base) ? `${base}${suffix}` : base;
  for (let n = 2; props.some((other) => other.name === name); n++) {
    name = `${base}${suffix}${n}`;
  }
  return name;
}

/**
 * Adds a property, with a free name. Those that read the same element become
 * one with it, in the place of the first. Returns the property that is in the
 * list.
 */
export function addProp(props: Prop[], prop: Prop): Prop {
  const shared = props.filter((other) => sameElement(other, prop));
  const [first] = shared;
  if (first === undefined) {
    prop.name = freeName(props, prop);
    props.push(prop);
    return prop;
  }
  const others = props.filter((other) => !shared.includes(other));
  // Unions first: elements on their own share something with a union, but not with each other.
  const merged = [...shared, prop]
    .toSorted((a, b) => Number(a.members === undefined) - Number(b.members === undefined))
    .reduce(mergedProp);
  merged.name = freeName(others, merged);
  props.splice(
    0,
    props.length,
    ...props.flatMap((other) => {
      if (other === first) {
        return [merged];
      }
      return shared.includes(other) ? [] : [other];
    }),
  );
  return merged;
}

export function textProp(
  typed: Typed,
  values?: { readonly default?: string; readonly fixed?: string },
): Prop {
  return {
    name: "value",
    tag: "text",
    type: typed.type,
    simple: typed.simple,
    defaultValue: values?.default,
    fixedValue: values?.fixed,
    optional: false,
    array: false,
  };
}

function memberOf<T extends Pick<UnionMember, "namespace" | "xmlName">>(
  members: readonly T[],
  member: Pick<UnionMember, "namespace" | "xmlName">,
): T | undefined {
  return members.find(
    (other) => other.xmlName === member.xmlName && other.namespace === member.namespace,
  );
}

export function hasMember(
  members: readonly Pick<UnionMember, "namespace" | "xmlName">[],
  member: Pick<UnionMember, "namespace" | "xmlName">,
): boolean {
  return memberOf(members, member) !== undefined;
}

/** The most common value; the first one wins a tie. */
export function mostCommon(values: readonly (string | undefined)[]): string | undefined {
  let best = values[0];
  let bestCount = 0;
  for (const value of values) {
    const count = values.filter((other) => other === value).length;
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

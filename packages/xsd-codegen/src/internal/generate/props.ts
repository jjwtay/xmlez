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

/** Whether two properties read the same element: both a single one, or both unions that share one. */
export function sameElement(a: Prop, b: Prop): boolean {
  if (a.tag !== "element" || b.tag !== "element") {
    return false;
  }
  const { members } = b;
  return a.members === undefined || members === undefined
    ? a.members === members && a.xmlName === b.xmlName && a.namespace === b.namespace
    : a.members.some((member) => hasMember(members, member));
}

/** Makes `same` an array that also has what `prop` reads. Both read the same element. */
export function mergeProp(same: Prop, prop: Prop): void {
  same.array = true;
  same.optional &&= prop.optional;
  if (same.nillable === true || prop.nillable === true) {
    same.nillable = true;
  }
  same.occurs =
    same.occurs === undefined || prop.occurs === undefined
      ? undefined
      : { min: same.occurs.min + prop.occurs.min, max: same.occurs.max + prop.occurs.max };
  const { members } = same;
  if (members !== undefined) {
    same.members = [
      ...members,
      ...(prop.members ?? []).filter((member) => !hasMember(members, member)),
    ];
  }
  if (same.tokens === true) {
    // Repeated lists would be arrays of arrays: read each as one string.
    same.tokens = false;
    same.type = "string";
    same.simple = undefined;
  }
}

/** Adds a property. It is merged into those that read the same element, or gets a free name. */
export function addProp(props: Prop[], prop: Prop): void {
  const [first, ...others] = props.filter((other) => sameElement(other, prop));
  if (first !== undefined) {
    for (const other of others) {
      mergeProp(first, other);
      props.splice(props.indexOf(other), 1);
    }
    mergeProp(first, prop);
    return;
  }
  const suffix = {
    kind: "Value",
    type: "Type",
    attribute: "Attribute",
    text: "Text",
    element: "Element",
    any: "Nodes",
    anyAttribute: "Attributes",
  }[prop.tag];
  const base = prop.name === "kind" && prop.tag !== "kind" ? "kindValue" : prop.name;
  let name = props.some((other) => other.name === base) ? `${base}${suffix}` : base;
  for (let n = 2; props.some((other) => other.name === name); n++) {
    name = `${base}${suffix}${n}`;
  }
  prop.name = name;
  props.push(prop);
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

export function hasMember(members: readonly UnionMember[], member: UnionMember): boolean {
  return members.some(
    (other) => other.xmlName === member.xmlName && other.namespace === member.namespace,
  );
}

/** Whether any member's element is already read by another property. */
export function conflicts(members: readonly UnionMember[], props: readonly Prop[]): boolean {
  return props.some(
    (prop) =>
      prop.tag === "element" &&
      (prop.members === undefined
        ? members.some(
            (member) => member.xmlName === prop.xmlName && member.namespace === prop.namespace,
          )
        : prop.members.some((member) => hasMember(members, member))),
  );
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

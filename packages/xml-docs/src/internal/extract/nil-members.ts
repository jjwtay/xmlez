/** Unions with a type for the element with `xsi:nil`, told apart from the others by `@xmlNil` alone. */

import type { Node } from "typescript/ast";
import type { Type } from "typescript/sync";
import type { NilMember } from "../model.js";
import { haveKinds, nilOf } from "./choices.js";
import { requireNamedType } from "./declarations.js";
import { isObject } from "./scalars.js";
import type { Extraction } from "./state.js";
import { typeNameOf } from "./xsi-types.js";

const REQUIREMENT =
  "@xmlNil requires an @xmlKind property in the same type, or a union with the type of the element";

interface NilSplit {
  readonly member: Type;
  /** The name of its `@xmlNil` property. */
  readonly property: string;
  /** The other members of the union. */
  readonly values: readonly Type[];
}

/**
 * The `@xmlNil` member of a union for one element, and the others: one type, or
 * several told apart by `@xmlType`. `undefined` when `@xmlKind` tells the members apart.
 */
export function splitNil(state: Extraction, union: readonly Type[]): NilSplit | undefined {
  if (union.length < 2 || !union.every(isObject) || haveKinds(state, union)) {
    return undefined;
  }
  const nils = union.flatMap((member) => {
    const property = nilOf(state, member);
    return property === undefined ? [] : [{ member, property }];
  });
  const [nil] = nils;
  if (nil === undefined || nils.length > 1) {
    return undefined;
  }
  const values = union.filter((candidate) => candidate !== nil.member);
  return values.length === 1 || values.every((value) => typeNameOf(state, value) !== undefined)
    ? { ...nil, values }
    : undefined;
}

/** The nil member in the model, or `undefined` after reporting why the union cannot have it. */
export function nilMemberOf(
  state: Extraction,
  { member, property, values }: NilSplit,
  nillable: boolean,
  node: Node,
): NilMember | undefined {
  if (nillable) {
    state.report(node, "A union with an @xmlNil member cannot have null: both are the nil element");
    return undefined;
  }
  const isShared = values.some((value) =>
    state.checker.getPropertiesOfType(value).some(({ name }) => name === property),
  );
  if (isShared) {
    state.report(node, `Only the @xmlNil member of a union may have the property "${property}"`);
    return undefined;
  }
  const typeName = requireNamedType(state, member, node);
  if (typeName === undefined) {
    return undefined;
  }
  state.nilMembers.add(typeName);
  return { typeName, property };
}

/** Reports the types with `@xmlNil` that nothing tells apart from the type of the element. */
export function reportNilAlone(state: Extraction): void {
  for (const [name, node] of state.nilWithoutKind) {
    if (!state.nilMembers.has(name)) {
      state.report(node, REQUIREMENT);
    }
  }
  for (const { name, node } of state.nilAlone) {
    // Otherwise the type has the message.
    if (state.nilMembers.has(name)) {
      state.report(node, REQUIREMENT);
    }
  }
}

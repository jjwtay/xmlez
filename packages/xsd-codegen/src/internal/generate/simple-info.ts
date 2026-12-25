/** What a simple type means in TypeScript: its category, literals and facets. */

import { type Facet, type SimpleType, XSD_NAMESPACE, splitClarkName } from "@xmlez/xsd";
import { restrict, uncheckedValue } from "../restrict.js";
import { type SimpleInfo, builtInInfo, hasIntegers, numberType } from "../simple.js";
import type { Context } from "./decl.js";
import type { GeneratorState } from "./state.js";

/** Whether a simple type is an enumeration of strings. */
function isEnum(info: SimpleInfo): boolean {
  return info.category === "string" && (info.literals?.length ?? 0) > 0;
}

/**
 * What a restriction makes of `base`. Warns, once for each restriction, when
 * the type does not have the values that it lists.
 */
export function restrictedInfo(
  state: GeneratorState,
  base: SimpleInfo,
  derivation: { readonly facets?: readonly Facet[] },
  context: Context,
): SimpleInfo {
  const value = uncheckedValue(base, derivation.facets);
  if (value !== undefined && state.quiet === 0 && !state.warnedUnchecked.has(derivation)) {
    state.warnedUnchecked.add(derivation);
    state.warn(
      context,
      `its values are not checked, since "${value}" can be written in other ways`,
    );
  }
  return restrict(base, derivation.facets);
}

/**
 * What `numbers: "exact"` makes of a union of numbers, with string `literals`
 * or without. `undefined` when only a plain string has all of its values as
 * they are written.
 */
function exactUnion(
  numbers: readonly SimpleInfo[],
  literals: readonly string[],
): Partial<SimpleInfo> | undefined {
  if (numbers.every((member) => numberType(member) === "number")) {
    return { exact: true, safe: true };
  }
  if (numbers.every(hasIntegers)) {
    return { exact: true };
  }
  return literals.length === 0 &&
    numbers.every((member) => hasIntegers(member) || member.decimal === true)
    ? { exact: true, decimal: true }
    : undefined;
}

export function simpleInfoOfKey(state: GeneratorState, key: string, context: Context): SimpleInfo {
  const cached = state.simpleInfos.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const component = state.set.types.get(key);
  if (component?.node.kind !== "simpleType") {
    return { category: "string" };
  }
  state.simpleInfos.set(key, { category: "string" });
  // The type is read once, so its warnings are given even where others are not.
  const { quiet } = state;
  state.quiet = 0;
  const info = simpleInfoOfNode(state, component.node, {
    ...context,
    document: component.document,
    label: `simpleType "${splitClarkName(key).local}"`,
  });
  state.quiet = quiet;
  state.simpleInfos.set(key, info);
  return info;
}

export function simpleInfoOfRef(
  state: GeneratorState,
  qname: string,
  context: Context,
): SimpleInfo {
  const key = state.set.resolveQName(qname, context.document);
  if (key === undefined) {
    return { category: "string" };
  }
  const { namespace, local } = splitClarkName(key);
  return namespace === XSD_NAMESPACE
    ? builtInInfo(local, state.numbers)
    : simpleInfoOfKey(state, key, context);
}

export function simpleInfoOfNode(
  state: GeneratorState,
  node: SimpleType,
  context: Context,
): SimpleInfo {
  const derivation = node.derivation;
  switch (derivation.kind) {
    case "restriction": {
      const base =
        derivation.base !== undefined
          ? simpleInfoOfRef(state, derivation.base, context)
          : derivation.simpleType !== undefined
            ? simpleInfoOfNode(state, derivation.simpleType, context)
            : { category: "string" as const };
      return restrictedInfo(state, base, derivation, context);
    }
    case "list": {
      const item =
        derivation.itemType !== undefined
          ? simpleInfoOfRef(state, derivation.itemType, context)
          : derivation.simpleType !== undefined
            ? simpleInfoOfNode(state, derivation.simpleType, context)
            : { category: "string" as const };
      return item.list === true ? { category: "string", list: true } : { ...item, list: true };
    }
    case "union": {
      const members = [
        ...(derivation.memberTypes?.split(/\s+/).filter(Boolean) ?? []).map((qname) =>
          simpleInfoOfRef(state, qname, context),
        ),
        ...(derivation.simpleTypes ?? []).map((member) => simpleInfoOfNode(state, member, context)),
      ];
      const literals = [...new Set(members.flatMap((member) => member.literals ?? []))];
      if (members.some((member) => member.list === true)) {
        return { category: "string", members };
      }
      if (members.length > 0 && members.every(isEnum)) {
        return { category: "string", literals };
      }
      if (
        members.some((member) => member.category === "number") &&
        members.every((member) => member.category === "number" || isEnum(member))
      ) {
        const numbers = members.filter((member) => member.category === "number");
        const exact = state.numbers === "exact" ? exactUnion(numbers, literals) : {};
        if (exact === undefined) {
          if (state.quiet === 0 && !state.warnedUnchecked.has(derivation)) {
            state.warnedUnchecked.add(derivation);
            state.warn(
              context,
              "its values are not checked, since only a string keeps the digits of all of them",
            );
          }
          return { category: "string", members };
        }
        return {
          category: "number",
          ...(literals.length === 0 ? {} : { literals }),
          ...(numbers.every(hasIntegers) ? { integers: true } : {}),
          ...exact,
          members,
        };
      }
      if (members.length > 0 && members.every((member) => member.category === "boolean")) {
        return { category: "boolean" };
      }
      return { category: "string", members };
    }
  }
}

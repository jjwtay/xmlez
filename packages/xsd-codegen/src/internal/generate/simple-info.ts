/** What a simple type means in TypeScript: its category, literals and facets. */

import { type SimpleType, XSD_NAMESPACE, splitClarkName } from "@xmlez/xsd";
import { type SimpleInfo, builtInInfo, hasIntegers, restrict } from "../simple.js";
import type { Context } from "./decl.js";
import type { GeneratorState } from "./state.js";

/** Whether a simple type is an enumeration of strings. */
function isEnum(info: SimpleInfo): boolean {
  return info.category === "string" && (info.literals?.length ?? 0) > 0;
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
  const info = simpleInfoOfNode(state, component.node, {
    ...context,
    document: component.document,
  });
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
  return namespace === XSD_NAMESPACE ? builtInInfo(local) : simpleInfoOfKey(state, key, context);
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
      return restrict(base, derivation.facets);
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
        return { category: "string" };
      }
      if (members.length > 0 && members.every(isEnum)) {
        return { category: "string", literals };
      }
      if (
        members.some((member) => member.category === "number") &&
        members.every((member) => member.category === "number" || isEnum(member))
      ) {
        const numbers = members.filter((member) => member.category === "number");
        return {
          category: "number",
          ...(literals.length === 0 ? {} : { literals }),
          ...(numbers.every(hasIntegers) ? { integers: true } : {}),
        };
      }
      if (members.length > 0 && members.every((member) => member.category === "boolean")) {
        return { category: "boolean" };
      }
      return { category: "string" };
    }
  }
}

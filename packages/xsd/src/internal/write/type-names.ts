/** The qualified names types are written with. */

import type { TypeModel } from "@xmlez/xml-docs";
import { tag } from "./tags.js";
import { ELEMENT_KEYS } from "./keys.js";
import type { QName } from "./names.js";
import { simpleTypeName } from "./simple-types.js";
import { elementBase, isAnonymous } from "./classify.js";
import type { WriterState } from "./state.js";

export function complexTypeName(state: WriterState, type: TypeModel): QName {
  const tagged = tag(type.annotations, "xsdComplexType");
  if (tagged !== undefined) {
    return state.resolve(tagged, `type ${type.name}`);
  }
  return { namespace: type.namespace?.uri ?? state.mainNamespace, local: type.name };
}

/** The schema name of a TypeScript type used as an element's type, or `undefined` if it is anonymous. */
export function typeNameOf(state: WriterState, typeName: string): QName | undefined {
  const type = state.types.get(typeName);
  if (type === undefined) {
    const alias = state.aliases.get(typeName);
    return alias === undefined
      ? { namespace: state.mainNamespace, local: typeName }
      : simpleTypeName(state, alias);
  }
  if (isAnonymous(type)) {
    return undefined;
  }
  if (tag(type.annotations, "xsdWrapper") !== undefined && type.base !== undefined) {
    return typeNameOf(state, type.base);
  }
  const base = elementBase(state, type);
  if (base !== undefined) {
    return typeNameOf(state, base);
  }
  if (tag(type.annotations, "xsdElement") !== undefined) {
    const parsed = state.parse(
      tag(type.annotations, "xsdElement") ?? "",
      ELEMENT_KEYS,
      `type ${type.name}`,
    );
    const declared = parsed.get("type");
    if (declared !== undefined && declared !== "") {
      return state.resolve(declared, `type ${type.name}`);
    }
  }
  return complexTypeName(state, type);
}

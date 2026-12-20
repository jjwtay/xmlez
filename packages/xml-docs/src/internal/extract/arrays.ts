/** Recognizes arrays, `XmlNode[]` and `Record<string, string>`. */

import { type Type, TypeFlags, type TypeReference } from "typescript/sync";
import { isObject } from "./scalars.js";
import type { Extraction } from "./state.js";

/** `Array<T>` and `ReadonlyArray<T>` are type references. */
function isArray(state: Extraction, type: Type): type is TypeReference {
  return state.checker.isArrayType(type);
}

export function arrayElementOf(state: Extraction, type: Type): Type | undefined {
  return isArray(state, type) ? state.checker.getTypeArguments(type)[0] : undefined;
}

export function isXmlNodeArray(state: Extraction, type: Type): boolean {
  return arrayElementOf(state, type)?.getAliasSymbol()?.name === "XmlNode";
}

export function isStringRecord(state: Extraction, type: Type): boolean {
  if (!isObject(type) || state.checker.getPropertiesOfType(type).length > 0) {
    return false;
  }
  const infos = state.checker.getIndexInfosOfType(type);
  return (
    infos.length === 1 &&
    infos.every(
      (info) =>
        (info.keyType.flags & TypeFlags.String) !== 0 &&
        (info.valueType.flags & TypeFlags.String) !== 0,
    )
  );
}

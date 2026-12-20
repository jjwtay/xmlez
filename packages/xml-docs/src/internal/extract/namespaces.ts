/** Reads `@xmlNamespace` tags. */

import type { Node } from "typescript/ast";
import type { JSDocTagInfo, Symbol as TsSymbol } from "typescript/sync";
import type { Namespace } from "../model.js";
import { tagText } from "./tag-names.js";
import { NCNAME } from "./xml-names.js";
import { xmlTags } from "./jsdoc.js";
import type { Extraction } from "./state.js";

/**
 * Parses an `@xmlNamespace uri prefix` tag. On a property, a tag without
 * text means "no namespace". Returns `null` for an invalid tag.
 */
export function parseNamespace(
  state: Extraction,
  tag: JSDocTagInfo,
  node: Node,
  onProperty: boolean,
): Namespace | undefined | null {
  const text = tagText(tag);
  if (text === "" && onProperty) {
    return undefined;
  }
  const parts = text.split(/\s+/);
  const [uri, prefix] = parts;
  if (parts.length !== 2 || uri === undefined || prefix === undefined) {
    state.report(node, "@xmlNamespace requires a namespace URI and a prefix");
    return null;
  }
  if (!NCNAME.test(prefix)) {
    state.report(node, `Invalid namespace prefix "${prefix}"`);
    return null;
  }
  return { uri, prefix };
}

/** A type's own `@xmlNamespace`, without diagnostics (they are reported when the type is described). */
export function typeNamespaceOf(state: Extraction, symbol: TsSymbol): Namespace | undefined {
  if (!state.typeNamespaces.has(symbol)) {
    const tag = xmlTags(state, symbol).find((candidate) => candidate.name === "xmlNamespace");
    const parts = tagText(tag).split(/\s+/);
    const [uri, prefix] = parts;
    state.typeNamespaces.set(
      symbol,
      parts.length === 2 && uri !== undefined && prefix !== undefined && NCNAME.test(prefix)
        ? { uri, prefix }
        : undefined,
    );
  }
  return state.typeNamespaces.get(symbol);
}

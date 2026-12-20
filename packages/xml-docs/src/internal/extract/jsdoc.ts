/** Reads JSDoc from symbols: `@xml*` tags, other tags and the comment text. */

import type { JSDocTagInfo, Symbol as TsSymbol } from "typescript/sync";
import type { Annotation } from "../model.js";
import { tagText } from "./tag-names.js";
import type { Extraction } from "./state.js";

export function xmlTags(state: Extraction, symbol: TsSymbol): readonly JSDocTagInfo[] {
  return state.checker.getJsDocTagsOfSymbol(symbol).filter((tag) => tag.name.startsWith("xml"));
}

export function docOf(state: Extraction, symbol: TsSymbol): string | undefined {
  const text = state.checker.getDocumentationCommentOfSymbol(symbol).trim();
  return text === "" ? undefined : text;
}

export function annotationsOf(state: Extraction, symbol: TsSymbol): readonly Annotation[] {
  return state.checker
    .getJsDocTagsOfSymbol(symbol)
    .filter((tag) => !tag.name.startsWith("xml"))
    .map((tag) => ({ name: tag.name, text: tagText(tag) }));
}

/** Reads a start tag between the containers: its name and attributes, resolved. */

import type { XmlStart } from "../../types.js";
import { isDeclaration, resolvedName, type Scope, scopeWith } from "../scope.js";
import { errorAt } from "./document.js";
import { resolveEntities } from "./entities.js";
import { currentScope, type SplitState } from "./state.js";

const TAG_NAME = /<([^\s/>]+)/y;
const ATTRIBUTE = /\s*([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;

export interface StartTag {
  readonly start: XmlStart;
  readonly tagName: string;
  readonly scope: Scope;
}

/** What comes at the place where `pattern` was last, or at the start for `at`. */
function match(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

function attributesOf(state: SplitState, tag: string, from: number): [string, string][] {
  const attributes: [string, string][] = [];
  // What is not an attribute ends this: the adapter finds that error.
  for (
    let found = match(ATTRIBUTE, tag, from);
    found !== null;
    found = match(ATTRIBUTE, tag, ATTRIBUTE.lastIndex)
  ) {
    const [, name = "", double, single] = found;
    const written = double ?? single ?? "";
    const value = resolveEntities(written, state.entities);
    if (value === undefined && isDeclaration(name)) {
      throw errorAt(
        state.tagPlace,
        `cannot resolve the entities in the namespace declaration ${name}`,
      );
    }
    attributes.push([name, value ?? written]);
  }
  return attributes;
}

export function readStartTag(state: SplitState, tag: string): StartTag {
  const tagName = match(TAG_NAME, tag, 0)?.[1];
  if (tagName === undefined) {
    throw errorAt(state.tagPlace, "expected the name of an element after <");
  }
  const attributes = attributesOf(state, tag, TAG_NAME.lastIndex);
  const scope = scopeWith(
    attributes.filter(([name]) => isDeclaration(name)),
    currentScope(state),
  );
  return {
    start: { name: resolvedName(tagName, scope), attributes: Object.fromEntries(attributes) },
    tagName,
    scope,
  };
}

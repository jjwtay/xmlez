/** Follows the elements of the source: containers, parts and kept elements. */

import { checkSize, errorAt, textSince } from "./document.js";
import type { SplitState } from "./state.js";
import { readStartTag } from "./tag.js";

/** Counts an element that has ended directly in the innermost container. */
function count(state: SplitState, name: string): void {
  const parent = state.containers.at(-1);
  if (parent === undefined) {
    return;
  }
  const before = parent.counts.get(name);
  parent.counts.set(name, (before ?? 0) + 1);
  if (before === undefined) {
    parent.namesSize += name.length;
    state.namesSize += name.length;
    checkSize(state);
  }
}

/** Ends the current part or kept element. */
function endElement(state: SplitState, { name, role }: NonNullable<SplitState["element"]>): void {
  const parent = state.containers.at(-1);
  state.element = undefined;
  if (role === "keep" && parent?.atStart) {
    parent.lead += textSince(state, state.elementIndex);
    parent.kept++;
  } else {
    count(state, name);
  }
}

/** After a start tag. */
export function onStartTag(state: SplitState, isEmpty: boolean): void {
  if (state.element !== undefined) {
    state.depth += isEmpty ? 0 : 1;
    return;
  }
  state.hasRoot = true;
  const tag = textSince(state, state.tagIndex);
  const { start, tagName, scope } = readStartTag(state, tag);
  const role = state.roleOf(start, state.parents);
  const parent = state.containers.at(-1);
  if (parent !== undefined && role !== "keep") {
    parent.atStart = false;
  }
  if (role !== "enter") {
    state.element = { name: start.name, role };
    state.elementIndex = state.tagIndex;
    state.depth = 1;
    if (isEmpty) {
      endElement(state, state.element);
    }
  } else if (isEmpty) {
    count(state, start.name);
  } else {
    state.parents.push(start);
    state.containers.push({
      start,
      tagName,
      tag,
      scope,
      lead: "",
      kept: 0,
      atStart: true,
      counts: new Map(),
      namesSize: 0,
    });
  }
}

/** After an end tag. */
export function onEndTag(state: SplitState): void {
  if (state.element !== undefined) {
    // Whether the names in it fit is for the adapter to find.
    state.depth--;
    if (state.depth === 0) {
      endElement(state, state.element);
    }
    return;
  }
  const name = textSince(state, state.tagIndex).slice("</".length, -">".length).trimEnd();
  const container = state.containers.at(-1);
  if (container?.tagName !== name) {
    const expected = container === undefined ? "no end tag" : `</${container.tagName}>`;
    throw errorAt(state.tagPlace, `expected ${expected}, got </${name}>`);
  }
  state.containers.pop();
  state.parents.pop();
  state.namesSize -= container.namesSize;
  count(state, container.start.name);
}

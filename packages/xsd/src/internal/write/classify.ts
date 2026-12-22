/** What a type model stands for: a complex type, an element, a holder, or nothing. */

import type { TypeModel } from "@xmlez/xml-docs";
import { tag } from "./tags.js";
import type { WriterState } from "./state.js";

function isHolder(type: TypeModel): boolean {
  return tag(type.annotations, "xsdSchema") !== undefined;
}

export function isSkipped(type: TypeModel): boolean {
  return (
    isHolder(type) ||
    tag(type.annotations, "xsdWrapper") !== undefined ||
    // It stands for an element with xsi:nil, which another type describes.
    type.fields.some((field) => field.kind === "nil")
  );
}

export function isAnonymous(type: TypeModel): boolean {
  return tag(type.annotations, "xsdAnonymous") !== undefined;
}

/** A root, or a type marked `@xsdElement`, declares a global element. */
export function isElement(state: WriterState, type: TypeModel): boolean {
  return tag(type.annotations, "xsdElement") !== undefined || state.model.roots.has(type.name);
}

/** A root that only adds `kind` to its base declares an element of the base type. */
export function elementBase(state: WriterState, type: TypeModel): string | undefined {
  if (
    !state.model.roots.has(type.name) ||
    tag(type.annotations, "xsdElement") !== undefined ||
    type.base === undefined
  ) {
    return undefined;
  }
  const own = type.fields.filter((field) => field.declaredBy === type.name);
  return own.every((field) => field.kind === "kind") ? type.base : undefined;
}

/** Whether a named complex type is written for this type. */
export function isComplexType(state: WriterState, type: TypeModel): boolean {
  if (isSkipped(type) || isAnonymous(type)) {
    return false;
  }
  if (tag(type.annotations, "xsdElement") !== undefined) {
    return false;
  }
  return !state.model.roots.has(type.name) || elementBase(state, type) === undefined;
}

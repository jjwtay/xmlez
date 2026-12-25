/** Marks a property with `@xmlOpenGroup`. */

import type { Node } from "typescript/ast";
import type { FieldModel } from "../model.js";
import type { Extraction } from "./state.js";

/** The field with what the tag among `names` says; reports a tag that does not fit. */
export function withOpenGroup(
  state: Extraction,
  field: FieldModel,
  names: ReadonlySet<string>,
  node: Node,
): FieldModel | undefined {
  if (!names.has("xmlOpenGroup")) {
    return field;
  }
  if (
    (field.kind === "element" || field.kind === "typed" || field.kind === "choice") &&
    !field.optional &&
    !field.repeated
  ) {
    return { ...field, openGroup: true };
  }
  state.report(node, "@xmlOpenGroup requires a property for one element that is not optional");
  return undefined;
}

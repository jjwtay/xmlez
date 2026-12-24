/** Generated readers of object types that leave an empty element out, for the `emptyScalars` read option. */

import type { TypeModel, ValueType } from "../model.js";
import type { EmitContext } from "./context.js";
import { namesOf, readName } from "./names.js";
import { elementReader, rejectsBlank } from "./scalars.js";

/** The names of the attributes a type declares, as the generated code compares them. */
export function declaredAttributes(type: TypeModel): readonly string[] {
  return type.fields.flatMap((field) =>
    field.kind === "attribute" ? [readName(field.namespace, field.xmlName)] : [],
  );
}

/** Whether an empty element is never a value of the type: its text is required and cannot be blank. */
function needsText(type: TypeModel | undefined): type is TypeModel {
  return (
    type !== undefined &&
    type.fields.some(
      (field) => field.kind === "text" && !field.optional && rejectsBlank(field.type),
    )
  );
}

/** Whether {@link optionalElementReader} can read an element of the type as `undefined`. */
export function mayBeAbsent(type: ValueType, context: EmitContext): boolean {
  return type.kind === "object" ? needsText(context.types.get(type.name)) : rejectsBlank(type);
}

/**
 * A reader for an element that can be left out. The reader of an object type
 * itself never returns `undefined`: a root or a required element that is empty
 * fails there, with the path of the element.
 */
export function optionalElementReader(type: ValueType, context: EmitContext): string {
  const reader = elementReader(type);
  const model = type.kind === "object" ? context.types.get(type.name) : undefined;
  if (!needsText(model)) {
    return reader;
  }
  const attributes = model.fields.some((field) => field.kind === "anyAttribute")
    ? '"any"'
    : namesOf(declaredAttributes(model), context);
  return `unlessEmpty(${reader}, ${attributes})`;
}

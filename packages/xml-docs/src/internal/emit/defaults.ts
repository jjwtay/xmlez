/** What fills in a required value, as code, for the `errors` read option: `@xmlDefault`, or `@default`. */

import { bigintCode, jsonCode, parseJson } from "../json-code.js";
import { literalOf } from "../json-code/scalars.js";
import type { FieldModel } from "../model.js";
import type { EmitContext } from "./context.js";

/**
 * The value of a field's `@default` tag. Only for an attribute, or an
 * element with a simple type: the text of an element is not among them, since
 * an optional element would then become its default. A tag that is not JSON of
 * the field's type is for people or other tools, and is ignored.
 */
function schemaDefaultOf(field: FieldModel): string | undefined {
  if (
    (field.kind !== "attribute" && field.kind !== "element") ||
    field.type.kind === "object" ||
    (field.kind === "element" && field.repeated)
  ) {
    return undefined;
  }
  const text = field.annotations.find((annotation) => annotation.name === "default")?.text.trim();
  return text === undefined
    ? undefined
    : (bigintCode(field, text) ?? literalOf(field.type, parseJson(text)));
}

/** The value of the `@xmlDefault` tag, which fits when there are no diagnostics, or else of `@default`. */
export function defaultOf(field: FieldModel, context: EmitContext): string | undefined {
  const isTagged =
    field.kind === "attribute" || field.kind === "element" || field.kind === "choice";
  return isTagged && field.xmlDefault !== undefined
    ? jsonCode(field, field.xmlDefault, context).code
    : schemaDefaultOf(field);
}

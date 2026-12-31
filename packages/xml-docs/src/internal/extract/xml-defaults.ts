/** Reads `@xmlDefault`, and checks it against the type of its property. */

import type { Node } from "typescript/ast";
import type { JSDocTagInfo } from "typescript/sync";
import { jsonCode, parseJson } from "../json-code.js";
import { type FieldModel, type FilledField, isForOneElement } from "../model.js";
import type { Extraction } from "./state.js";
import { tagText } from "./tag-names.js";

const REQUIREMENT =
  "@xmlDefault requires a property for an attribute or one element, which is not optional and has a simple type or one object type";

function canHaveDefault(field: FieldModel): field is FilledField {
  return (
    !field.optional &&
    (field.kind === "attribute" ||
      (field.kind === "element" && !field.repeated) ||
      (field.kind === "choice" && isForOneElement(field)))
  );
}

/** Types share the properties that they inherit, so each problem is reported once. */
function reportOnce(state: Extraction, node: Node, message: string): void {
  const sourceFile = node.getSourceFile();
  state.reportOnceAt(sourceFile, node.getStart(sourceFile, true), message);
}

/** The field with the JSON of its tag, if there is one; reports a tag that cannot be on it. */
export function withXmlDefault(
  state: Extraction,
  field: FieldModel,
  tag: JSDocTagInfo | undefined,
  node: Node,
): FieldModel | undefined {
  if (tag === undefined) {
    return field;
  }
  if (!canHaveDefault(field)) {
    reportOnce(state, node, REQUIREMENT);
    return undefined;
  }
  const xmlDefault = tagText(tag);
  if (parseJson(xmlDefault) === undefined) {
    reportOnce(
      state,
      node,
      `@xmlDefault requires JSON, with an @ in it as \\u0040 and a backtick as \\u0060; got '${xmlDefault}'`,
    );
    return undefined;
  }
  const filled = { ...field, xmlDefault };
  state.xmlDefaults.push({ field: filled, node });
  return filled;
}

/**
 * Reports the defaults that do not fit their types, once all types are known.
 * Not when there is another problem: its property is missing in the types then.
 */
export function reportWrongDefaults(state: Extraction): void {
  if (state.diagnostics.length > 0) {
    return;
  }
  const context = { types: state.types, typeRef: (name: string) => name };
  for (const { field, node } of state.xmlDefaults) {
    const { problem } = jsonCode(field, field.xmlDefault, context);
    if (problem !== undefined) {
      reportOnce(state, node, `@xmlDefault does not fit: ${problem}`);
    }
  }
}

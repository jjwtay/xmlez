/** The JSON Schema tags of a property. */

import { constraintTags, occursTags, valueTag } from "../json-schema.js";
import type { Prop } from "./decl.js";

/** The JSON Schema tags of a property: its element's occurrences, or its value's facets and default. */
export function schemaTags(prop: Prop): string[] {
  if (prop.array) {
    return prop.occurs === undefined ? [] : occursTags(prop.occurs.min, prop.occurs.max);
  }
  const simple = prop.simple;
  if (simple === undefined) {
    return [];
  }
  return [
    ...(simple.named ? [] : constraintTags(simple.info)),
    ...(prop.defaultValue === undefined ? [] : valueTag("default", prop.defaultValue, simple.info)),
    ...(prop.fixedValue === undefined ? [] : valueTag("const", prop.fixedValue, simple.info)),
  ];
}

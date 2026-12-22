/** Where a type's `xs:any` content goes among its elements. */

import type { Prop } from "./decl.js";

/** Moves the property for wildcards, of which a type has one, behind the properties read so far. */
export function moveWildcardLast(props: Prop[]): void {
  const index = props.findIndex((prop) => prop.tag === "any");
  if (index !== -1) {
    props.push(...props.splice(index, 1));
  }
}

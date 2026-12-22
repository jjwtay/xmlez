/** Property access, object keys and element names in generated code. */

import type { Namespace } from "../model.js";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

export function key(property: string): string {
  // As a plain key, `__proto__` sets the prototype of an object literal.
  if (property === "__proto__") {
    return '["__proto__"]';
  }
  return IDENTIFIER.test(property) ? property : JSON.stringify(property);
}

export function access(object: string, property: string): string {
  return IDENTIFIER.test(property)
    ? `${object}.${property}`
    : `${object}[${JSON.stringify(property)}]`;
}

/** Whether every object has a property of this name, such as `toString`. */
export function isInherited(property: string): boolean {
  return property in Object.prototype;
}

/** The name a reader matches: a Clark name for an element in a namespace. */
export function readName(namespace: Namespace | undefined, local: string): string {
  return namespace === undefined ? local : `{${namespace.uri}}${local}`;
}

/** The qualified name a writer emits. */
export function writeName(namespace: Namespace | undefined, local: string): string {
  return namespace === undefined ? local : `${namespace.prefix}:${local}`;
}

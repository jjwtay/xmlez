/** Property access, object keys and element names in generated code. */

import type { Namespace } from "../model.js";
import type { EmitContext } from "./context.js";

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

/**
 * An expression for a name that a reader matches. A Clark name is a constant of
 * the module, since most of them are needed in several places.
 */
export function nameOf(name: string, { names }: EmitContext): string {
  if (!name.startsWith("{")) {
    return JSON.stringify(name);
  }
  const known = names.get(name);
  if (known !== undefined) {
    return known;
  }
  const constant = `N${names.size}`;
  names.set(name, constant);
  return constant;
}

/** An array of names that a reader matches. */
export function namesOf(names: readonly string[], context: EmitContext): string {
  return `[${names.map((name) => nameOf(name, context)).join(", ")}]`;
}

/** The key of an object with a member for each name. */
export function nameKey(name: string, context: EmitContext): string {
  const expression = nameOf(name, context);
  return expression.startsWith('"') ? expression : `[${expression}]`;
}

/** The entities that a DOCTYPE declares, and the limits on them. */

import { characterOf } from "./characters.js";

/** Entities by name, with the text that a reference stands for. */
export type Entities = ReadonlyMap<string, string>;

/** An entity declaration: `%` of a parameter entity, the name, and the value unless it is external. */
const DECLARATION =
  /<!ENTITY\s+(%\s+)?([^\s"'%<>&]+)\s+(?:"([^"]*)"|'([^']*)'|(?:SYSTEM|PUBLIC)\b(?:"[^"]*"|'[^']*'|[^>"'])*)\s*>/g;
const CHARACTER_REFERENCE = /&#(?:(\d+)|x([\da-fA-F]+));/g;
const REFERENCE = /&(?:#(\d+)|#x([\da-fA-F]+)|([^\s;&<"'#]+));/g;
const PREDEFINED: Entities = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

/** The most characters that all references to declared entities give together. */
const MAX_LENGTH = 100_000;
/** The most entities that use each other. */
const MAX_DEPTH = 4;

/** Whether XML or the DOCTYPE declares an entity with exactly this name. */
export function isKnownEntity(name: string, entities: Entities): boolean {
  return PREDEFINED.has(name) || entities.has(name);
}

/**
 * The entities that the internal subset of `doctype` declares. An entity that
 * cannot be used is left out, so that a reference to it is an error: external
 * ones, ones with elements, and ones that use an unknown one.
 */
export function declaredEntities(doctype: string): Entities {
  const values = declaredValues(doctype);
  const entities = new Map<string, string>();
  const textOf = (name: string, depth: number): string | undefined => {
    const known = PREDEFINED.get(name) ?? entities.get(name);
    if (known !== undefined) return known;
    const value = values.get(name);
    if (value === undefined || value.includes("<") || depth > MAX_DEPTH) return undefined;
    let isUsable = true;
    let length = 0;
    const text = value.replace(
      REFERENCE,
      (reference: string, decimal?: string, hex?: string, inner?: string) => {
        const part = inner === undefined ? characterOf(decimal, hex) : textOf(inner, depth + 1);
        if (part === undefined) isUsable = false;
        length = checkLength(length + (part?.length ?? 0));
        return part ?? reference;
      },
    );
    if (!isUsable) return undefined;
    entities.set(name, text);
    return text;
  };
  for (const name of values.keys()) textOf(name, 1);
  return entities;
}

/** The values as declared, with the characters of their references such as `&#65;`. */
function declaredValues(doctype: string): Entities {
  const values = new Map<string, string>();
  for (const [, parameter, name = "", double, single] of doctype.matchAll(DECLARATION)) {
    const value = double ?? single;
    // The first declaration counts. External and parameter entities are not read.
    if (parameter !== undefined || value === undefined) continue;
    if (values.has(name) || PREDEFINED.has(name)) continue;
    values.set(
      name,
      value.replace(CHARACTER_REFERENCE, (reference: string, decimal?: string, hex?: string) => {
        const character = characterOf(decimal, hex);
        if (character === undefined) throw new Error(`Character not allowed: ${reference}`);
        return character;
      }),
    );
  }
  return values;
}

/** Throws when the references in `xml` give more text than the limit, before any is read. */
export function checkExpansion(xml: string, entities: Entities): void {
  if (entities.size === 0) return;
  let length = 0;
  for (const [, , , name] of xml.matchAll(REFERENCE)) {
    if (name !== undefined) length = checkLength(length + (entities.get(name)?.length ?? 0));
  }
}

function checkLength(length: number): number {
  if (length > MAX_LENGTH) throw new Error("Entities are too long");
  return length;
}

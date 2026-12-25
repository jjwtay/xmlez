/** The entities that a DOCTYPE declares, and the limits on them. */

import { characterOf } from "./characters.js";

/** Entities by name, with the value that the DOCTYPE declares, or `undefined` for external ones. */
export type Entities = ReadonlyMap<string, string | undefined>;

/**
 * An entity declaration: `%` of a parameter entity, the name, and the value
 * unless it is external. Or a quoted value of another declaration, in which
 * nothing is declared. Without a `<` after `SYSTEM`, a declaration that does not
 * end stops at the next one, so that many of them take no longer.
 */
const DECLARATION =
  /<!ENTITY\s+(%\s+)?([^\s"'%<>&]+)\s+(?:"([^"]*)"|'([^']*)'|(?:SYSTEM|PUBLIC)\b(?:"[^"]*"|'[^']*'|[^<>"'])*)\s*>|"[^"]*"|'[^']*'/g;
const CHARACTER_REFERENCE = /&#(?:(\d+)|x([\da-fA-F]+));/g;
const REFERENCE = /&(?:#(\d+)|#x([\da-fA-F]+)|([^\s;&<"'#]+));/g;
const PREDEFINED: ReadonlyMap<string, string> = new Map([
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

/** The entities of the internal subset of `doctype`, with characters for references as `&#65;`. */
export function declaredEntities(doctype: string): Entities {
  const entities = new Map<string, string | undefined>();
  for (const [, parameter, name, double, single] of doctype.matchAll(DECLARATION)) {
    const value = double ?? single;
    // Parameter entities are not read, and have names of their own.
    if (name === undefined || parameter !== undefined) continue;
    // The first declaration counts, also when it is external and cannot be read.
    if (entities.has(name) || PREDEFINED.has(name)) continue;
    entities.set(
      name,
      value?.replace(CHARACTER_REFERENCE, (reference: string, decimal?: string, hex?: string) => {
        const character = characterOf(decimal, hex);
        if (character === undefined) throw new Error(`Character not allowed: ${reference}`);
        return character;
      }),
    );
  }
  return entities;
}

/**
 * Defines `entities` in `target`, the entities of a parser, which looks one up
 * once for each reference that it reads. Only then is the text made and
 * counted, so that declarations alone cost nothing.
 */
export function defineEntities(target: Record<string, string>, entities: Entities): void {
  const texts = new Map<string, string>();
  let length = 0;
  for (const name of entities.keys()) {
    Object.defineProperty(target, name, {
      get: (): string => {
        const text = textOf(name, entities, texts, 1);
        if (text === undefined || text === "") throw new Error(`Unknown entity &${name};`);
        length = checkLength(length + text.length);
        return text;
      },
    });
  }
}

/**
 * The text of an entity, which `texts` keeps, or `undefined` when it cannot be used: when it is not
 * declared, has elements, or uses one that cannot be used.
 */
function textOf(
  name: string,
  entities: Entities,
  texts: Map<string, string>,
  depth: number,
): string | undefined {
  const known = texts.get(name);
  if (known !== undefined) return known;
  const value = entities.get(name);
  if (value === undefined || value.includes("<") || depth > MAX_DEPTH) return undefined;
  let text = "";
  let last = 0;
  for (const match of value.matchAll(REFERENCE)) {
    const [reference, decimal, hex, inner] = match;
    const part =
      inner === undefined
        ? characterOf(decimal, hex)
        : (PREDEFINED.get(inner) ?? textOf(inner, entities, texts, depth + 1));
    if (part === undefined) return undefined;
    text += value.slice(last, match.index) + part;
    last = match.index + reference.length;
    checkLength(text.length);
  }
  text += value.slice(last);
  texts.set(name, text);
  return text;
}

function checkLength(length: number): number {
  if (length > MAX_LENGTH) throw new Error("Entities are too long");
  return length;
}

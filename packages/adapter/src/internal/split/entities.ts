/** The entities that a DOCTYPE declares, and attribute values with entities resolved. */

/** A declared entity: its text, and what that stands for once it was needed (`null` when it cannot be resolved). */
interface Entity {
  readonly text: string;
  resolved?: string | null;
}

export type Entities = ReadonlyMap<string, Entity>;

/** The most characters that one value can stand for: nested entities can grow without end. */
const MAX_LENGTH = 100_000;
/** How deep entities can be in one another. */
const MAX_DEPTH = 100;

const PREDEFINED: ReadonlyMap<string, string> = new Map([
  ["lt", "<"],
  ["gt", ">"],
  ["amp", "&"],
  ["quot", '"'],
  ["apos", "'"],
]);

/** Comments, instructions and other quoted values are matched too, so that nothing in them is a declaration. */
const DECLARATION =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!ENTITY\s+([^\s%"']+)\s+(?:"([^"]*)"|'([^']*)')\s*>|"[^"]*"|'[^']*'/g;
const REFERENCE = /&(?:#(\d+)|#x([\da-fA-F]+)|([^\s&;#]+));|&/g;

function character(decimal: string | undefined, hex: string | undefined): string | undefined {
  const code = decimal === undefined ? Number.parseInt(hex ?? "", 16) : Number(decimal);
  return code > 0 && code <= 0x10_ff_ff ? String.fromCodePoint(code) : undefined;
}

/** The entities that a DOCTYPE declares in itself. The first declaration of a name counts. */
export function entitiesOf(doctype: string): Entities {
  const entities = new Map<string, Entity>();
  for (const [, name, double, single] of doctype.matchAll(DECLARATION)) {
    if (name !== undefined && !entities.has(name)) {
      // References to characters are resolved here, and those to entities where it is used.
      const text = (double ?? single ?? "").replaceAll(
        /&#(?:(\d+)|x([\da-fA-F]+));/g,
        (reference, decimal?: string, hex?: string) => character(decimal, hex) ?? reference,
      );
      entities.set(name, { text });
    }
  }
  return entities;
}

function entityText(name: string, entities: Entities, depth: number): string | undefined {
  const entity = entities.get(name);
  if (entity === undefined || depth > MAX_DEPTH) {
    return undefined;
  }
  if (entity.resolved === undefined) {
    // One that contains itself finds this, and cannot be resolved.
    entity.resolved = null;
    entity.resolved = resolve(entity.text, entities, depth + 1) ?? null;
  }
  return entity.resolved ?? undefined;
}

function resolve(value: string, entities: Entities, depth: number): string | undefined {
  let text = "";
  let at = 0;
  for (const match of value.matchAll(REFERENCE)) {
    const [reference, decimal, hex, name] = match;
    const resolved =
      name === undefined
        ? character(decimal, hex)
        : (PREDEFINED.get(name) ?? entityText(name, entities, depth));
    if (resolved === undefined) {
      return undefined;
    }
    text += value.slice(at, match.index) + resolved;
    at = match.index + reference.length;
    if (text.length > MAX_LENGTH) {
      return undefined;
    }
  }
  text += value.slice(at);
  // Only what entities add is limited: a long value without any is as it is.
  return at > 0 && text.length > MAX_LENGTH ? undefined : text;
}

/** What an attribute value stands for; `undefined` when something in it cannot be resolved. */
export function resolveEntities(value: string, entities: Entities): string | undefined {
  return value.includes("&") ? resolve(value, entities, 0) : value;
}

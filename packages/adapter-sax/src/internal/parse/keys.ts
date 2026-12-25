/** The names of attributes in the tree. */

/** The most names that are kept. */
const MAX_KEYS = 1024;

const keys = new Map<string, `@_${string}`>();

/** `@_` and `name`. Documents repeat names, so that each string is made once. */
export function attributeKey(name: string): `@_${string}` {
  let key = keys.get(name);
  if (key === undefined) {
    key = `@_${name}`;
    if (keys.size >= MAX_KEYS) keys.clear();
    keys.set(name, key);
  }
  return key;
}

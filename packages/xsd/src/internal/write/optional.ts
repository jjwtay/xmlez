/** Builds object literals without `undefined` properties. */

/** `{ [key]: value }`, or nothing when the value is `undefined`. */
export function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  const result: Partial<Record<K, V>> = {};
  if (value !== undefined) {
    result[key] = value;
  }
  return result;
}

import type { Options } from "./types.js";

/** The greeting used when {@link Options.greeting} is not given. */
export const DEFAULT_GREETING = "Hello";

/**
 * Adds two numbers.
 *
 * @param a - The first number.
 * @param b - The second number.
 * @returns Their sum.
 * @example
 * ```ts
 * add(1, 2); // 3
 * ```
 */
export function add(a: number, b: number): number {
  return a + b;
}

/**
 * Greets someone, with {@link DEFAULT_GREETING} unless `options` say otherwise.
 *
 * @deprecated Use a template literal.
 * @see {@link add}
 */
export function greet(name: string, options: Options = {}): string {
  const greeting = options.greeting ?? DEFAULT_GREETING;
  return `${greeting}, ${name}!`;
}

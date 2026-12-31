/** The error for a JSON value that does not fit a type, with where it is and what is wrong. */

/** Stops the conversion of a value. Its message completes "it does not fit: ". */
export class Misfit extends Error {
  constructor(path: string, problem: string) {
    super(`${path === "" ? "the value" : path} ${problem}`);
  }
}

function shown(value: unknown): string {
  if (Array.isArray(value)) {
    return "an array";
  }
  if (typeof value === "object" && value !== null) {
    return "an object";
  }
  // JSON has no infinity: `1e400` becomes one.
  return typeof value === "number" && !Number.isFinite(value)
    ? "one that is too large"
    : JSON.stringify(value);
}

/** A value of another type than the one that is expected. */
export function wrongType(path: string, expected: string, value: unknown): Misfit {
  return new Misfit(path, `must be ${expected}, got ${shown(value)}`);
}

/** A required property that is not there. */
export function missing(path: string, property: string): Misfit {
  return new Misfit(path, `must have the property ${JSON.stringify(property)}`);
}

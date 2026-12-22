/** The runtime helpers that leave out what cannot be read, and report it: the `errors` read option. */

import type { Helper } from "./context.js";

/**
 * A reader throws an `XmlDataError`, with or without the option. With it, the
 * error passes up to the nearest value that can be left out, or has a default,
 * and is caught there. So a required value takes the object that has it along,
 * and at the root the document is rejected.
 */
export const RECOVERY_HELPERS: readonly Helper[] = [
  {
    // What is reported in a value counts only when the value is kept, so those
    // reports wait until it is read. An error of the callback is not caught.
    name: "attempt",
    code: `function attempt<T>(
  read: (options: XmlReadOptions) => T,
  options: XmlReadOptions,
): { readonly value: T } | { readonly error: XmlDataError } {
  const reports: XmlReadReport[] = [];
  let value: T;
  try {
    value = read({ ...options, onReport: (report) => reports.push(report) });
  } catch (error) {
    if (error instanceof XmlDataError) {
      return { error };
    }
    throw error;
  }
  for (const report of reports) {
    options.onReport?.(report);
  }
  return { value };
}`,
  },
  {
    name: "reportError",
    code: `function reportError(
  reason: XmlReadReportReason,
  error: XmlDataError,
  path: string,
  name: string | undefined,
  options: XmlReadOptions,
): void {
  options.onReport?.({
    reason,
    path,
    ...(name === undefined ? {} : { name }),
    message: error.path === path ? error.reason : error.message,
    error,
  });
}`,
  },
  {
    // A value that can be left out: a list of it, or an empty one.
    name: "kept",
    code: `function kept<T>(
  read: (options: XmlReadOptions) => T,
  path: string,
  name: string | undefined,
  options: XmlReadOptions,
): readonly T[] {
  if (options.errors !== "report") {
    return [read(options)];
  }
  const result = attempt(read, options);
  if ("value" in result) {
    return [result.value];
  }
  reportError("invalid", result.error, path, name, options);
  return [];
}`,
  },
  {
    // A required value with a @default.
    name: "orDefault",
    code: `function orDefault<T>(
  read: (options: XmlReadOptions) => T,
  path: string,
  name: string,
  value: T,
  options: XmlReadOptions,
): T {
  if (options.errors !== "report") {
    return read(options);
  }
  const result = attempt(read, options);
  if ("value" in result) {
    return result.value;
  }
  reportError("defaultUsed", result.error, path, name, options);
  return value;
}`,
  },
  {
    // The first element that can be read, where at most one is expected. The
    // elements after it are the ones too many, or not the preferred one. When
    // none can be read and a value is needed, the first error is thrown.
    name: "firstReadable",
    code: `function firstReadable<T>(
  found: readonly Child[],
  path: string,
  read: (child: Child, path: string, options: XmlReadOptions) => T,
  tooMany: (() => XmlDataError) | undefined,
  needed: boolean,
  options: XmlReadOptions,
): T | undefined {
  const names = found.map((child) => child.name);
  const seen = new Map<string, number>();
  let value: T | undefined;
  let failure: XmlDataError | undefined;
  for (const child of found) {
    const { name } = child;
    const index = seen.get(name) ?? 0;
    seen.set(name, index + 1);
    const isOnly = names.indexOf(name) === names.lastIndexOf(name);
    const at = path + "/" + localName(name) + (isOnly ? "" : "[" + index + "]");
    if (value !== undefined) {
      if (tooMany === undefined) {
        const message = "another element is preferred";
        options.onReport?.({ reason: "notPreferred", path: at, name, message });
      } else {
        reportError("tooMany", tooMany(), at, name, options);
      }
      continue;
    }
    const result = attempt((inner) => read(child, at, inner), options);
    if ("value" in result) {
      value = result.value;
    } else {
      failure ??= result.error;
      reportError("invalid", result.error, at, name, options);
    }
  }
  if (needed && value === undefined && failure !== undefined) {
    throw failure;
  }
  return value;
}`,
  },
];

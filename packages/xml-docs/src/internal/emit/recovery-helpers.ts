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
  read: (options: Reading) => T,
  options: Reading,
): { readonly value: T } | { readonly error: XmlDataError } {
  const { reports } = options;
  const start = reports.length;
  let value: T;
  options.depth++;
  try {
    value = read(options);
  } catch (error) {
    reports.length = start;
    if (error instanceof XmlDataError) {
      return { error };
    }
    throw error;
  } finally {
    options.depth--;
  }
  if (options.depth === 0 && reports.length > 0) {
    for (const report of reports.splice(0)) {
      options.given.onReport?.(report);
    }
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
  options: Reading,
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
  read: (options: Reading) => T,
  path: string,
  name: string | undefined,
  options: Reading,
): readonly T[] {
  if (!options.recovers) {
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
    // For the only element there is, where a value is needed: the error is
    // reported here, and then goes on to what needs the value.
    name: "neededOne",
    code: `function neededOne<T>(
  read: (options: Reading) => T,
  path: string,
  name: string,
  options: Reading,
): T {
  if (!options.recovers) {
    return read(options);
  }
  const result = attempt(read, options);
  if ("value" in result) {
    return result.value;
  }
  reportError("invalid", result.error, path, name, options);
  throw result.error;
}`,
  },
  {
    // A required value with a @default.
    name: "orDefault",
    code: `function orDefault<T>(
  read: (options: Reading) => T,
  path: string,
  name: string,
  value: T,
  options: Reading,
): T {
  if (!options.recovers) {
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
    // A required object with an @xmlDefault, whose `value` makes a new one each time.
    name: "orFilled",
    code: `function orFilled<T>(
  read: (options: Reading) => T,
  path: string,
  name: string,
  value: () => T,
  options: Reading,
): T {
  if (!options.recovers) {
    return read(options);
  }
  const result = attempt(read, options);
  if ("value" in result) {
    return result.value;
  }
  reportError("defaultUsed", result.error, path, name, options);
  return value();
}`,
  },
  {
    // The same for an object that an unknown member can leave out. That is a value
    // here, and not an error, so that the reports of the unknown elements stay.
    name: "orFilledUnlessKnown",
    code: `function orFilledUnlessKnown<T>(
  read: (options: Reading) => T | UnknownMemberError,
  path: string,
  name: string,
  value: () => T,
  options: Reading,
): T | UnknownMemberError {
  const result = orFilled<T | UnknownMemberError>(read, path, name, value, options);
  if (!options.recovers || !(result instanceof UnknownMemberError)) {
    return result;
  }
  reportError("defaultUsed", result, path, name, options);
  return value();
}`,
  },
  {
    // The first element that can be read, where at most one is expected. The
    // elements after it are the ones too many, or not the preferred one. When
    // none can be read and a value is needed, the first error is thrown. An
    // `UnknownMemberError` as a value is kept only when no other can be read.
    name: "firstReadable",
    code: `function firstReadable<T>(
  found: readonly Child[],
  path: string,
  read: (child: Child, path: string, options: Reading) => T,
  tooMany: (() => XmlDataError) | undefined,
  needed: boolean,
  options: Reading,
): T | undefined {
  const names = found.map((child) => child.name);
  const seen = new Map<string, number>();
  let value: T | undefined;
  let left: T | undefined;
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
    if ("error" in result) {
      failure ??= result.error;
      reportError("invalid", result.error, at, name, options);
    } else if (result.value instanceof XmlDataError) {
      left ??= result.value;
    } else {
      value = result.value;
    }
  }
  if (needed && value === undefined && failure !== undefined) {
    throw failure;
  }
  return value === undefined ? left : value;
}`,
  },
];

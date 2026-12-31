/** The runtime helpers that leave out the parent of an unknown member: the `unknownMembers` read option. */

import type { Helper } from "./context.js";

/**
 * A missing member is an `UnknownMemberError` when only elements in foreign
 * namespaces are there. It goes up as a value until the rest of the parent is
 * read, so that another error in it wins, and is thrown then. The nearest
 * reader of a value that can be left out catches it; without one it is the
 * error that there is without the option.
 */
export const OPEN_GROUP_HELPERS: readonly Helper[] = [
  { name: "UnknownMemberError", code: "class UnknownMemberError extends XmlDataError {}" },
  {
    // With `errors: "report"` too, the unknown elements are the only reports. But
    // a member with a @default is an error then, so that `orDefault` uses it.
    name: "openMember",
    code: `function openMember<T>(
  value: T | undefined,
  children: readonly Child[],
  path: string,
  members: readonly string[],
  known: readonly string[],
  options: Reading,
  hasDefault = false,
): T | UnknownMemberError {
  if (value !== undefined) {
    return value;
  }
  const unknown = children.filter((child) => !known.some((name) => is(child, name)));
  if (
    options.given.unknownMembers === "leaveOut" &&
    !(hasDefault && options.recovers) &&
    unknown.length > 0 &&
    unknown.every((child) => isForeign(child)) &&
    !children.some((child) => members.some((name) => is(child, name)))
  ) {
    return new UnknownMemberError(path, "missing required value");
  }
  return fail(path, "missing required value");
}`,
  },
  {
    name: "isForeign",
    code: `function isForeign({ name }: Child): boolean {
  const uri = name.slice(1, name.lastIndexOf("}"));
  return uri !== "" && !KNOWN_NAMESPACES.includes(uri);
}`,
  },
  {
    // For a value that has to be there: its parent is left out too, once it is read.
    name: "orUnknownMember",
    code: `function orUnknownMember<T>(read: Read<T>): Read<T | UnknownMemberError> {
  return (element, path, scope, options) => {
    try {
      return read(element, path, scope, options);
    } catch (error) {
      if (error instanceof UnknownMemberError) {
        return error;
      }
      throw error;
    }
  };
}`,
  },
  {
    // For a value that can be left out. The unknown elements are reported already.
    name: "unlessUnknownMember",
    code: `function unlessUnknownMember<T>(read: Read<T>): Read<T | undefined> {
  return (element, path, scope, options) => {
    try {
      return read(element, path, scope, options);
    } catch (error) {
      if (error instanceof UnknownMemberError) {
        return undefined;
      }
      throw error;
    }
  };
}`,
  },
];

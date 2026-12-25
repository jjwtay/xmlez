/** The runtime helpers that report what a document has and the result does not: the `onReport` read option. */

import type { Helper } from "./context.js";

/**
 * A reader calls `reportUnread` with the names its type reads, only when there
 * is a callback, so that nothing is searched for without one.
 */
export const REPORT_HELPERS: readonly Helper[] = [
  {
    // The part of a name before the colon, if the document does not declare it.
    name: "undeclaredPrefix",
    code: `function undeclaredPrefix(name: string, scope: Scope): string | undefined {
  const colon = name.indexOf(":");
  const prefix = name.slice(0, Math.max(colon, 0));
  return prefix === "" || (ownValue(scope, prefix) ?? "") !== "" ? undefined : prefix;
}`,
  },
  {
    // The name in a report: as types have it, or as written when its prefix has no namespace.
    name: "elementName",
    code: `function elementName(element: XmlElement, scope: Scope, options: Reading): string {
  const tag = getTagName(element);
  const colon = tag.indexOf(":");
  const uri = namespaceOf(scope, tag.slice(0, Math.max(colon, 0)), options);
  return uri === "" ? tag : "{" + uri + "}" + tag.slice(colon + 1);
}`,
  },
  {
    name: "reportEmpty",
    code: `function reportEmpty(path: string, name: string, options: Reading): void {
  options.onReport?.({ reason: "emptyValue", path, name, message: "no value" });
}`,
  },
  {
    name: "reportElements",
    code: `function reportElements(
  reason: XmlReadReportReason,
  found: readonly Pick<Child, "name" | "scope">[],
  path: string,
  message: string,
  options: Reading,
): void {
  const names = found.map((child) => child.name);
  const seen = new Map<string, number>();
  for (const { name, scope } of found) {
    const index = seen.get(name) ?? 0;
    seen.set(name, index + 1);
    const prefix = name.startsWith("{") ? undefined : undeclaredPrefix(name, scope);
    options.onReport?.({
      reason,
      path:
        path +
        "/" +
        localName(name) +
        (names.indexOf(name) === names.lastIndexOf(name) ? "" : "[" + index + "]"),
      name,
      message:
        prefix === undefined ? message : message + ': the prefix "' + prefix + '" is not declared',
    });
  }
}`,
  },
  {
    // Declarations and xsi: attributes are not content, also when xsi is not declared.
    name: "reportAttributes",
    code: `function reportAttributes(
  element: XmlElement,
  path: string,
  scope: Scope,
  declared: readonly string[],
  options: Reading,
): void {
  const attributes = element[":@"];
  if (attributes === undefined) {
    return;
  }
  for (const key of Object.keys(attributes)) {
    if (!key.startsWith("@_")) {
      continue;
    }
    const raw = key.slice(2);
    const prefix = undeclaredPrefix(raw, scope);
    const name = prefix === undefined ? attributeName(raw, scope, options) : raw;
    if (
      raw !== "xmlns" &&
      !raw.startsWith("xmlns:") &&
      prefix !== "xsi" &&
      !name.startsWith("{http://www.w3.org/2001/XMLSchema-instance}") &&
      !declared.includes(raw) &&
      !declared.includes(name)
    ) {
      options.onReport?.({
        reason: "unknownAttribute",
        path: path + "/@" + raw,
        name,
        message:
          "unknown attribute" +
          (prefix === undefined ? "" : ': the prefix "' + prefix + '" is not declared'),
      });
    }
  }
}`,
  },
  {
    // For a nil element: its xsi:type is not read, and `reportAttributes` leaves it out.
    name: "reportXsiType",
    code: `function reportXsiType(
  element: XmlElement,
  path: string,
  scope: Scope,
  options: Reading,
): void {
  const name = "{http://www.w3.org/2001/XMLSchema-instance}type";
  for (const raw of Object.keys(getAttributes(element))) {
    if (attributeName(raw, scope, options) === name) {
      options.onReport?.({
        reason: "unknownAttribute",
        path: path + "/@" + raw,
        name,
        message: "unknown attribute",
      });
    }
  }
}`,
  },
  {
    name: "reportUnread",
    code: `function reportUnread(
  element: XmlElement,
  children: readonly Child[],
  path: string,
  scope: Scope,
  elements: readonly string[] | "any",
  attributes: readonly string[] | "any",
  text: boolean,
  options: Reading,
): void {
  if (attributes !== "any") {
    reportAttributes(element, path, scope, attributes, options);
  }
  if (!text && textOf(element).trim() !== "") {
    options.onReport?.({ reason: "unknownText", path, message: "unknown text" });
  }
  if (elements === "any") {
    return;
  }
  const unknown: Pick<Child, "name" | "scope">[] = [];
  for (const child of children) {
    if (!elements.some((name) => is(child, name))) {
      unknown.push({
        name: elementName(child.element, child.scope, options),
        scope: child.scope,
      });
    }
  }
  if (unknown.length > 0) {
    reportElements("unknownElement", unknown, path, "unknown element", options);
  }
}`,
  },
  {
    // The element around the items of an @xmlList, which has no type of its own.
    name: "listElement",
    code: `function listElement<T>(
  item: string,
  read: (children: readonly Child[], path: string, options: Reading) => T,
): Read<T> {
  return (element, path, scope, options) => {
    const children = childElements(element, scope, options);
    if (options.onReport !== undefined) {
      reportUnread(element, children, path, scope, [item], [], false, options);
    }
    return read(children, path, options);
  };
}`,
  },
];

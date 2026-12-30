/** The runtime helpers a generated module can contain. */

import type { Helper } from "./context.js";
import { DECLARATION_HELPERS } from "./declaration-helpers.js";
import { OPEN_GROUP_HELPERS } from "./open-group-helpers.js";
import { PATH_HELPERS } from "./path-helpers.js";
import { PREFIX_HELPERS } from "./prefix-helpers.js";
import { RECOVERY_HELPERS } from "./recovery-helpers.js";
import { REPORT_HELPERS } from "./report-helpers.js";

/**
 * Runtime helpers, emitted in this order when (transitively) referenced.
 *
 * Expected element names are either literal tag names, compared as written,
 * or Clark names (`{namespace-uri}local`), resolved against the in-scope
 * namespace declarations.
 *
 * The read options of the parse call are passed down as the last argument of
 * every reader, so that any of them can consult an option.
 */
export const HELPERS: readonly Helper[] = [
  {
    name: "Scalar",
    code: "type Scalar<T> = (text: string, path: string, options: Reading) => T;",
  },
  {
    // The options as they were given, and what is kept for the time of one read.
    // `reports` are those from inside values that can still be left out, with
    // `depth` of them inside of each other. `names` are the full names that
    // were made, by namespace and then by the name as it is written, and
    // `rootNames` those in the scope of the root, where most elements are.
    name: "Reading",
    code: `interface Reading {
  readonly given: XmlReadOptions;
  readonly recovers: boolean;
  readonly onReport: ((report: XmlReadReport) => void) | undefined;
  readonly reports: XmlReadReport[];
  depth: number;
  readonly names: Map<string, Map<string, string>>;
  readonly root: Scope;
  readonly rootNames: Map<string, string>;
}`,
  },
  {
    name: "readingOf",
    code: `function readingOf(given: XmlReadOptions, root: Scope): Reading {
  const reports: XmlReadReport[] = [];
  const reading: Reading = {
    given,
    recovers: given.errors === "report" || given.errors === "ignore",
    onReport:
      given.onReport === undefined || given.errors === "ignore"
        ? undefined
        : (report) => {
            if (reading.depth === 0) {
              given.onReport?.(report);
            } else {
              reports.push(report);
            }
          },
    reports,
    depth: 0,
    names: new Map(),
    root,
    rootNames: new Map(),
  };
  return reading;
}`,
  },
  { name: "Scope", code: "type Scope = Readonly<Record<string, string>>;" },
  {
    name: "Read",
    code: `type Read<T> = (
  element: XmlElement,
  path: string,
  scope: Scope,
  options: Reading,
) => T;`,
  },
  {
    // `name` is the Clark name, and `tag` the name as it is written. A type
    // without a namespace is matched by the tag, so `is` compares both.
    name: "Child",
    code: `interface Child {
  readonly element: XmlElement;
  readonly scope: Scope;
  readonly tag: string;
  readonly name: string;
}`,
  },
  {
    name: "XML_SCOPE",
    code: `const XML_SCOPE: Scope = { xml: "http://www.w3.org/XML/1998/namespace" };`,
  },
  {
    name: "fail",
    code: `function fail(path: string, message: string): never {
  throw new XmlDataError(path, message);
}`,
  },
  {
    // For names that a document or a caller gives: a plain lookup would also
    // find what every object inherits, such as `toString`.
    name: "ownValue",
    code: `function ownValue<T>(record: Readonly<Record<string, T>>, name: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, name) ? record[name] : undefined;
}`,
  },
  {
    // For properties with a name that every object inherits. In a class, a
    // getter is a value and a method is not; what has no prototype itself is
    // Object.prototype.
    name: "declares",
    code: `function declares(value: object, name: string): boolean {
  let owner: object | null = value;
  while (owner !== null) {
    const found = Object.getOwnPropertyDescriptor(owner, name);
    const parent: object | null = Object.getPrototypeOf(owner);
    if (found !== undefined) {
      return owner === value || (parent !== null && found.get !== undefined);
    }
    owner = parent;
  }
  return false;
}`,
  },
  {
    name: "required",
    code: `function required<T>(value: T | undefined, path: string): T {
  return value === undefined ? fail(path, "missing required value") : value;
}`,
  },
  { name: "scalarString", code: "const scalarString: Scalar<string> = (text) => text;" },
  {
    // The text itself, since a number would lose digits, without the white
    // space that XML Schema collapses.
    name: "scalarDecimal",
    code: `const scalarDecimal: Scalar<string> = (text, path) =>
  /^[ \\t\\r\\n]*([+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+))[ \\t\\r\\n]*$/.exec(text)?.[1] ??
  fail(path, 'expected a decimal, got "' + text + '"');`,
  },
  {
    // The forms of XML Schema: Number would also read Infinity and 0x10, and
    // not INF.
    name: "numberOf",
    code: `function numberOf(text: string): number | undefined {
  const trimmed = text.trim();
  if (/^[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  if (trimmed === "NaN") {
    return NaN;
  }
  return /^[+-]?INF$/.test(trimmed) ? (trimmed.startsWith("-") ? -Infinity : Infinity) : undefined;
}`,
  },
  {
    name: "scalarNumber",
    code: `const scalarNumber: Scalar<number> = (text, path) =>
  numberOf(text) ?? fail(path, 'expected a number, got "' + text + '"');`,
  },
  {
    // The forms of XML Schema, and without an exponent, which a decimal cannot
    // have. The digits are those of String, with the decimal point moved.
    name: "numberText",
    code: `const numberText = (value: number | string): string => {
  const text = String(value);
  if (typeof value === "string" || Number.isNaN(value)) {
    return text;
  }
  if (!Number.isFinite(value)) {
    return value < 0 ? "-INF" : "INF";
  }
  const [, sign = "", first = "", rest = "", exponent] =
    /^(-?)([0-9])(?:\\.([0-9]+))?e([+-][0-9]+)$/.exec(text) ?? [];
  if (exponent === undefined) {
    return text;
  }
  const point = Number(exponent) + 1;
  const digits = first + rest;
  return point > 0
    ? sign + digits.padEnd(point, "0")
    : sign + "0." + "0".repeat(-point) + digits;
};`,
  },
  {
    // Only the white space XML Schema collapses, as for booleans.
    name: "integerOf",
    code: `function integerOf(text: string): bigint | undefined {
  const digits = /^[ \\t\\r\\n]*([+-]?[0-9]+)[ \\t\\r\\n]*$/.exec(text)?.[1];
  return digits === undefined ? undefined : BigInt(digits);
}`,
  },
  {
    name: "scalarBigint",
    code: `const scalarBigint: Scalar<bigint> = (text, path) =>
  integerOf(text) ?? fail(path, 'expected an integer, got "' + text + '"');`,
  },
  {
    // An integer text is never read as a safe integer other than itself, so
    // only the numbers beyond them need a comparison. INF and NaN are values
    // of xs:double, and not integers.
    name: "exactly",
    code: `function exactly<T>(read: Scalar<T>): Scalar<T> {
  return (text, path, options) => {
    const value = read(text, path, options);
    if (typeof value !== "number" || Number.isSafeInteger(value)) {
      return value;
    }
    if (!Number.isFinite(value) && !/[0-9]/.test(text)) {
      return fail(path, 'expected a finite number, got "' + text + '"');
    }
    return !Number.isFinite(value) ||
      (options.given.inexactIntegers !== "round" &&
        /^[+-]?[0-9]+$/.test(text.trim()) &&
        BigInt(text) !== BigInt(value))
      ? fail(path, text.trim() + " cannot be read exactly as a number")
      : value;
  };
}`,
  },
  {
    // The digits, where String would write an exponent or round them.
    name: "integerText",
    code: `const integerText = (value: number | string): string =>
  typeof value === "number" && Number.isInteger(value)
    ? BigInt(value).toString()
    : numberText(value);`,
  },
  {
    name: "scalarBoolean",
    // xs:boolean collapses white space, and XML Schema's is narrower than
    // what String.prototype.trim removes: a no-break space stays in the value.
    code: `const scalarBoolean: Scalar<boolean> = (text, path, options) => {
  const trimmed = text.replace(/^[ \\t\\r\\n]+|[ \\t\\r\\n]+$/g, "");
  const value = options.given.booleans === "ignoreCase" ? trimmed.toLowerCase() : trimmed;
  if (value === "true" || value === "1") {
    return true;
  }
  if (value === "false" || value === "0") {
    return false;
  }
  return fail(path, 'expected a boolean, got "' + text + '"');
};`,
  },
  {
    name: "quoted",
    code: `function quoted(values: readonly string[]): string {
  return values.map((value) => '"' + value + '"').join(", ");
}`,
  },
  {
    name: "scalarEnum",
    code: `function scalarEnum<const T extends string>(values: readonly T[]): Scalar<T> {
  return (text, path) =>
    values.find((value) => value === text) ??
    fail(path, "expected one of " + quoted(values) + ', got "' + text + '"');
}`,
  },
  {
    name: "scalarEnumOrNumber",
    code: `function scalarEnumOrNumber<const T extends string>(values: readonly T[]): Scalar<T | number> {
  return (text, path) => {
    const literal = values.find((value) => value === text);
    if (literal !== undefined) {
      return literal;
    }
    return (
      numberOf(text) ??
      fail(path, "expected a number or one of " + quoted(values) + ', got "' + text + '"')
    );
  };
}`,
  },
  {
    name: "scalarEnumOrBigint",
    code: `function scalarEnumOrBigint<const T extends string>(values: readonly T[]): Scalar<T | bigint> {
  return (text, path) =>
    values.find((value) => value === text) ??
    integerOf(text) ??
    fail(path, "expected an integer or one of " + quoted(values) + ', got "' + text + '"');
}`,
  },
  {
    // Wraps the scalars for which blank text is never a value, as the emitter
    // decides. Only the white space XML Schema collapses counts as blank.
    name: "orAbsent",
    code: `function orAbsent<T>(read: Scalar<T>): Scalar<T | undefined> {
  return (text, path, options) =>
    options.given.emptyScalars === "absent" && /^[ \\t\\r\\n]*$/.test(text)
      ? undefined
      : read(text, path, options);
}`,
  },
  {
    // Members that can be undefined become optional, as in the types.
    name: "Defined",
    code: `type Defined<T> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & { [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined> };`,
  },
  {
    // Leaves out the members that are undefined, and keeps the order of the
    // others. `for in` is faster than Object.keys here. An assignment would lose a member named `__proto__`: readers of
    // types that have one do not use this.
    name: "defined",
    code: `function defined<const T extends object>(members: T): Defined<T>;
function defined(members: Readonly<Record<string, unknown>>): object {
  const result: Record<string, unknown> = {};
  for (const name in members) {
    const value = members[name];
    if (value !== undefined && Object.prototype.hasOwnProperty.call(members, name)) {
      result[name] = value;
    }
  }
  return result;
}`,
  },
  {
    name: "filled",
    code: `function filled<T extends { readonly length: number }>(values: T): T | undefined {
  return values.length === 0 ? undefined : values;
}`,
  },
  {
    name: "present",
    code: `function present<T>(values: readonly (T | undefined)[]): T[] {
  return values.flatMap((value) => (value === undefined ? [] : [value]));
}`,
  },
  {
    name: "scopeOf",
    code: `function scopeOf(element: XmlElement, parent: Scope): Scope {
  const attributes = element[":@"];
  if (attributes === undefined) {
    return parent;
  }
  let scope = parent;
  for (const [key, value] of Object.entries(attributes)) {
    if (key === "@_xmlns") {
      scope = { ...scope, "": value };
    } else if (key.startsWith("@_xmlns:")) {
      scope = { ...scope, [key.slice(8)]: value };
    }
  }
  return scope;
}`,
  },
  {
    // Aliases are applied here, where a prefix is resolved, and not where the
    // scope is built: the scope keeps the URIs the document declared, which
    // selfContained writes onto raw content. A prefix without a declaration
    // is not a name in no namespace, so the key "" does not cover it.
    name: "namespaceOf",
    code: `function namespaceOf(scope: Scope, prefix: string, options: Reading): string {
  const uri = ownValue(scope, prefix) ?? "";
  const alias = uri === "" && prefix !== "" ? undefined : options.given.namespaceAliases?.[uri];
  return typeof alias === "string" ? alias : uri;
}`,
  },
  {
    name: "clarkName",
    code: `function clarkName(tag: string, scope: Scope, options: Reading): string {
  const colon = tag.indexOf(":");
  const prefix = colon === -1 ? "" : tag.slice(0, colon);
  return "{" + namespaceOf(scope, prefix, options) + "}" + tag.slice(colon + 1);
}`,
  },
  {
    // Whether a child has a name, which is a Clark name, or a tag as written
    // when the element of the type has no namespace.
    name: "is",
    code: `function is(child: Child, name: string): boolean {
  return child.name === name || child.tag === name;
}`,
  },
  {
    // The name that a child has in a table of readers. When its tag and its
    // Clark name are both there, the first of them in the table wins.
    name: "nameIn",
    code: `function nameIn(child: Child, readers: Readonly<Record<string, unknown>>): string | undefined {
  const isTag = ownValue(readers, child.tag) !== undefined;
  if (ownValue(readers, child.name) === undefined) {
    return isTag ? child.tag : undefined;
  }
  return isTag ? Object.keys(readers).find((name) => is(child, name)) : child.name;
}`,
  },
  {
    // The children that a table has a reader for, each with the name it has there.
    name: "named",
    code: `function named(
  children: readonly Child[],
  readers: Readonly<Record<string, unknown>>,
): Child[] {
  const found: Child[] = [];
  for (const child of children) {
    const name = nameIn(child, readers);
    if (name !== undefined) {
      found.push(name === child.name ? child : { ...child, name });
    }
  }
  return found;
}`,
  },
  {
    name: "matches",
    code: `function matches(
  element: XmlElement,
  scope: Scope,
  name: string,
  options: Reading,
): boolean {
  const tag = getTagName(element);
  return tag === name || clarkName(tag, scope, options) === name;
}`,
  },
  {
    name: "localName",
    code: `function localName(name: string): string {
  return name.slice(name.indexOf("}") + 1);
}`,
  },
  {
    name: "textOf",
    code: `function textOf(element: XmlElement): string {
  let text = "";
  for (const node of getChildren(element)) {
    if (isXmlText(node)) {
      text += node["#text"];
    }
  }
  return text;
}`,
  },
  {
    // The full name of a tag or of the key of an attribute with a prefix, made
    // once for each namespace. Not by scope: an element that declares anything
    // has one of its own, which would be kept until the end of the read.
    name: "fullName",
    code: `function fullName(key: string, scope: Scope, options: Reading): string {
  const inRoot = scope === options.root ? options.rootNames.get(key) : undefined;
  if (inRoot !== undefined) {
    return inRoot;
  }
  const start = key.startsWith("@_") ? 2 : 0;
  const colon = key.indexOf(":");
  const uri = namespaceOf(scope, colon === -1 ? "" : key.slice(start, colon), options);
  const names = options.names.get(uri) ?? new Map<string, string>();
  options.names.set(uri, names);
  const name = names.get(key) ?? "{" + uri + "}" + key.slice(colon === -1 ? start : colon + 1);
  names.set(key, name);
  if (scope === options.root) {
    options.rootNames.set(key, name);
  }
  return name;
}`,
  },
  {
    // Made once by each reader, which passes them to everything that looks for
    // an element. They are not kept longer, since a caller can change the tree.
    name: "childElements",
    code: `function childElements(element: XmlElement, scope: Scope, options: Reading): Child[] {
  const children: Child[] = [];
  for (const node of getChildren(element)) {
    if (!isXmlText(node)) {
      const childScope = scopeOf(node, scope);
      const tag = getTagName(node);
      children.push({
        element: node,
        scope: childScope,
        tag,
        name: fullName(tag, childScope, options),
      });
    }
  }
  return children;
}`,
  },
  {
    name: "tokens",
    code: `function tokens<T>(read: Scalar<T>): Scalar<T[]> {
  return (text, path, options) =>
    text
      .split(/[ \\t\\r\\n]+/)
      .filter((token) => token !== "")
      .map((token, index) => read(token, path + "[" + index + "]", options));
}`,
  },
  {
    // An error in a needed one is for the element that has it.
    name: "attributeValue",
    code: `function attributeValue<T>(
  raw: string,
  path: string,
  name: string,
  read: Scalar<T>,
  options: Reading,
  needed: boolean,
): T | undefined {
  const readRaw = (inner: Reading): T => {
    const value = read(raw, path, inner);
    if (value === undefined) {
      reportEmpty(path, name, inner);
    }
    return value;
  };
  return needed ? readRaw(options) : kept(readRaw, path, name, options)[0];
}`,
  },
  {
    name: "attribute",
    code: `function attribute<T>(
  element: XmlElement,
  name: string,
  path: string,
  read: Scalar<T>,
  options: Reading,
  needed = false,
): T | undefined {
  const attributes = element[":@"];
  const raw = attributes === undefined ? undefined : ownValue(attributes, "@_" + name);
  return raw === undefined
    ? undefined
    : attributeValue(raw, path + "/@" + name, name, read, options, needed);
}`,
  },
  {
    name: "otherAttributes",
    code: `function otherAttributes(
  element: XmlElement,
  scope: Scope,
  declared: readonly string[],
): Record<string, string> {
  return withDeclarations(
    Object.fromEntries(
      Object.entries(getAttributes(element)).filter(([name]) => !declared.includes(name)),
    ),
    scope,
  );
}`,
  },
  {
    name: "attributeName",
    code: `function attributeName(name: string, scope: Scope, options: Reading): string {
  const colon = name.indexOf(":");
  return colon === -1
    ? name
    : "{" + namespaceOf(scope, name.slice(0, colon), options) + "}" + name.slice(colon + 1);
}`,
  },
  {
    // The value of the first attribute with a prefix that has this full name.
    name: "prefixedAttribute",
    code: `function prefixedAttribute(
  element: XmlElement,
  scope: Scope,
  name: string,
  options: Reading,
): string | undefined {
  const attributes = element[":@"];
  if (attributes === undefined) {
    return undefined;
  }
  for (const [key, value] of Object.entries(attributes)) {
    if (
      key.startsWith("@_") &&
      key.includes(":") &&
      fullName(key, scope, options) === name
    ) {
      return value;
    }
  }
  return undefined;
}`,
  },
  {
    name: "qualifiedAttribute",
    code: `function qualifiedAttribute<T>(
  element: XmlElement,
  scope: Scope,
  name: string,
  path: string,
  read: Scalar<T>,
  options: Reading,
  needed = false,
): T | undefined {
  const raw = prefixedAttribute(element, scope, name, options);
  return raw === undefined
    ? undefined
    : attributeValue(raw, path, name, read, options, needed);
}`,
  },
  {
    name: "otherQualifiedAttributes",
    code: `function otherQualifiedAttributes(
  element: XmlElement,
  scope: Scope,
  declared: readonly string[],
  options: Reading,
): Record<string, string> {
  return withDeclarations(
    Object.fromEntries(
      Object.entries(getAttributes(element)).filter(
        ([name]) =>
          !declared.includes(name) && !declared.includes(attributeName(name, scope, options)),
      ),
    ),
    scope,
  );
}`,
  },
  {
    name: "xsiTypeOf",
    code: `function xsiTypeOf(
  element: XmlElement,
  scope: Scope,
  options: Reading,
): string | undefined {
  const raw = prefixedAttribute(
    element,
    scope,
    "{http://www.w3.org/2001/XMLSchema-instance}type",
    options,
  );
  if (raw === undefined) {
    return undefined;
  }
  const value = raw.trim();
  const colon = value.indexOf(":");
  const uri = namespaceOf(scope, colon === -1 ? "" : value.slice(0, colon), options);
  return uri === "" ? value.slice(colon + 1) : "{" + uri + "}" + value.slice(colon + 1);
}`,
  },
  {
    name: "byXsiType",
    code: `function byXsiType<T>(
  fallback: Read<T> | undefined,
  readers: Readonly<Record<string, Read<T>>>,
): Read<T> {
  return (element, path, scope, options) => {
    const type = xsiTypeOf(element, scope, options);
    const read = type === undefined ? fallback : ownValue(readers, type);
    if (read === undefined) {
      return fail(path, type === undefined ? "missing xsi:type" : 'unknown xsi:type "' + type + '"');
    }
    return read(element, path, scope, options);
  };
}`,
  },
  {
    name: "nillable",
    code: `function nillable<T>(read: Read<T>): Read<T | null> {
  return (element, path, scope, options) => {
    if (!isNil(element, scope, options)) {
      return read(element, path, scope, options);
    }
    if (options.onReport !== undefined) {
      reportUnread(element, childElements(element, scope, options), path, scope, [], [], false, options);
      reportXsiType(element, path, scope, options);
    }
    return null;
  };
}`,
  },
  {
    name: "isNil",
    code: `function isNil(element: XmlElement, scope: Scope, options: Reading): boolean {
  const nil = prefixedAttribute(
    element,
    scope,
    "{http://www.w3.org/2001/XMLSchema-instance}nil",
    options,
  )?.trim();
  return nil === "true" || nil === "1";
}`,
  },
  {
    name: "nilOr",
    code: `function nilOr<T>(readNil: Read<T>, read: Read<T>): Read<T> {
  return (element, path, scope, options) =>
    (isNil(element, scope, options) ? readNil : read)(element, path, scope, options);
}`,
  },
  {
    // For an element whose only member in a union is the nil one.
    name: "onlyNil",
    code: `function onlyNil(path: string): never {
  return fail(path, "expected xsi:nil");
}`,
  },
  {
    // Wraps the readers of object types whose text is required and cannot be
    // blank, where the element can be left out. An attribute that the type
    // reads keeps the element, since leaving it out would lose the attribute.
    name: "unlessEmpty",
    code: `function unlessEmpty<T>(
  read: Read<T>,
  attributes: readonly string[] | "any",
): Read<T | undefined> {
  return (element, path, scope, options) => {
    const empty =
      options.given.emptyScalars === "absent" &&
      getChildren(element).every(isXmlText) &&
      /^[ \\t\\r\\n]*$/.test(textOf(element)) &&
      !Object.keys(getAttributes(element)).some((raw) => {
        const name = attributeName(raw, scope, options);
        return (
          raw !== "xmlns" &&
          !raw.startsWith("xmlns:") &&
          !name.startsWith("{http://www.w3.org/2001/XMLSchema-instance}") &&
          (attributes === "any" || attributes.includes(raw) || attributes.includes(name))
        );
      });
    if (!empty) {
      return read(element, path, scope, options);
    }
    if (options.onReport !== undefined) {
      reportEmpty(path, elementName(element, scope, options), options);
      reportUnread(element, childElements(element, scope, options), path, scope, [], [], true, options);
    }
    return undefined;
  };
}`,
  },
  {
    name: "optionalText",
    code: `function optionalText<T>(
  element: XmlElement,
  path: string,
  read: Scalar<T>,
  options: Reading,
): T | undefined {
  const text = textOf(element);
  return text === ""
    ? undefined
    : kept((inner) => read(text, path, inner), path, undefined, options)[0];
}`,
  },
  {
    name: "scalarElement",
    code: `function scalarElement<T>(read: Scalar<T>): Read<T> {
  return (element, path, scope, options) => {
    const value = read(textOf(element), path, options);
    if (options.onReport !== undefined) {
      if (value === undefined) {
        reportEmpty(path, elementName(element, scope, options), options);
      }
      reportUnread(element, childElements(element, scope, options), path, scope, [], [], true, options);
    }
    return value;
  };
}`,
  },
  {
    name: "one",
    code: `function one<T>(
  children: readonly Child[],
  path: string,
  name: string,
  read: Read<T>,
  options: Reading,
  needed = false,
): T | undefined {
  let first: Child | undefined;
  let count = 0;
  for (const child of children) {
    if (is(child, name)) {
      first ??= child;
      count++;
    }
  }
  if (first === undefined) {
    return undefined;
  }
  const tooMany = (): XmlDataError =>
    new XmlDataError(path, "expected at most one <" + localName(name) + ">, found " + count);
  if (options.recovers && count > 1) {
    return firstReadable(
      children.filter((child) => is(child, name)).map((child) => ({ ...child, name })),
      path,
      (child, at, inner) => read(child.element, at, child.scope, inner),
      tooMany,
      needed,
      options,
    );
  }
  if (count > 1) {
    throw tooMany();
  }
  const { element, scope } = first;
  const at = path + "/" + localName(name);
  if (needed) {
    return neededOne((inner) => read(element, at, scope, inner), at, name, options);
  }
  return options.recovers
    ? kept((inner) => read(element, at, scope, inner), at, name, options)[0]
    : read(element, at, scope, options);
}`,
  },
  {
    name: "many",
    code: `function many<T>(
  children: readonly Child[],
  path: string,
  name: string,
  read: Read<T>,
  options: Reading,
): T[] {
  const values: T[] = [];
  let index = 0;
  for (const child of children) {
    if (is(child, name)) {
      const at = path + "/" + localName(name) + "[" + index++ + "]";
      if (options.recovers) {
        values.push(
          ...kept((inner) => read(child.element, at, child.scope, inner), at, name, options),
        );
      } else {
        values.push(read(child.element, at, child.scope, options));
      }
    }
  }
  return values;
}`,
  },
  {
    name: "choice",
    code: `function choice<T>(
  children: readonly Child[],
  path: string,
  readers: Readonly<Record<string, Read<T>>>,
  options: Reading,
): T[] {
  const found = named(children, readers);
  const starts = pathStarts(found);
  const values: T[] = [];
  for (const child of found) {
    const read = readers[child.name] ?? fail(path, "no reader for " + child.name);
    const at = pathIn(found, child, path, starts);
    if (options.recovers) {
      values.push(
        ...kept((inner) => read(child.element, at, child.scope, inner), at, child.name, options),
      );
    } else {
      values.push(read(child.element, at, child.scope, options));
    }
  }
  return values;
}`,
  },
  {
    // For error messages: a local name that several of the names have says
    // nothing about which element is meant, so those keep their namespace.
    name: "distinctName",
    code: `function distinctName(name: string, names: readonly string[]): string {
  const local = localName(name);
  return names.some((other) => other !== name && localName(other) === local) ? name : local;
}`,
  },
  {
    // With more than one element, the read option preferElements can single
    // one out. If that one is empty and reads as absent, it is still an error:
    // the values of the others are not dropped for nothing.
    name: "oneOf",
    code: `function oneOf<T>(
  children: readonly Child[],
  path: string,
  readers: Readonly<Record<string, Read<T>>>,
  options: Reading,
  needed = false,
): T | undefined {
  const found = named(children, readers);
  const [only] = found;
  if (only !== undefined && found.length === 1 && options.recovers) {
    const { element, scope, name } = only;
    const at = path + "/" + localName(name);
    const readOnly = (inner: Reading): T =>
      (readers[name] ?? fail(at, "no reader for " + name))(element, at, scope, inner);
    return needed
      ? neededOne(readOnly, at, name, options)
      : kept(readOnly, at, name, options)[0];
  }
  const names = Object.keys(readers);
  const preferred =
    found.length > 1
      ? found.filter((child) => options.given.preferElements?.includes(child.name) === true)
      : found;
  const tooMany = (): XmlDataError =>
    new XmlDataError(
      path,
      "expected at most one of " +
        names.map((name) => "<" + distinctName(name, names) + ">").join(", ") +
        ", found " +
        found.length,
    );
  if (options.recovers) {
    return firstReadable(
      [...preferred, ...found.filter((child) => !preferred.includes(child))],
      path,
      ({ element: child, name, scope: childScope }, at, inner) =>
        (readers[name] ?? fail(at, "no reader for " + name))(child, at, childScope, inner),
      found.length > 1 && preferred.length === 1 ? undefined : tooMany,
      needed,
      options,
    );
  }
  const [first] = preferred;
  const read = first === undefined ? undefined : readers[first.name];
  const value =
    first === undefined || read === undefined || preferred.length > 1
      ? undefined
      : read(first.element, path + "/" + localName(first.name), first.scope, options);
  if (found.length > 1 && value === undefined) {
    throw tooMany();
  }
  if (found.length > 1 && options.onReport !== undefined) {
    const others = found.filter((child) => child !== first);
    reportElements("notPreferred", others, path, "another element is preferred", options);
  }
  return value;
}`,
  },
  {
    name: "mixed",
    code: `function mixed<T>(
  element: XmlElement,
  children: readonly Child[],
  path: string,
  readers: Readonly<Record<string, Read<T>>>,
  options: Reading,
): (string | T)[] {
  const found = named(children, readers);
  const starts = pathStarts(found);
  let next = 0;
  return getChildren(element).flatMap((node): readonly (string | T)[] => {
    if (isXmlText(node)) {
      return [node["#text"]];
    }
    const child = found[next];
    const read = child && readers[child.name];
    if (child?.element !== node || read === undefined) {
      return [];
    }
    next++;
    const at = pathIn(found, child, path, starts);
    return kept((inner) => read(node, at, child.scope, inner), at, child.name, options);
  });
}`,
  },
  {
    name: "freePrefixes",
    code: `function freePrefixes(node: XmlNode, declared: ReadonlySet<string>, free: Set<string>): void {
  if (isXmlText(node)) {
    return;
  }
  const attributes = Object.keys(getAttributes(node));
  const inScope = new Set(declared);
  for (const name of attributes) {
    if (name === "xmlns") {
      inScope.add("");
    } else if (name.startsWith("xmlns:")) {
      inScope.add(name.slice(6));
    }
  }
  // An attribute without a prefix is in no namespace, whatever the default one is.
  const prefixed = attributes.filter((name) => name.includes(":") && !name.startsWith("xmlns:"));
  for (const name of [getTagName(node), ...prefixed]) {
    const colon = name.indexOf(":");
    const prefix = colon === -1 ? "" : name.slice(0, colon);
    if (!inScope.has(prefix)) {
      free.add(prefix);
    }
  }
  for (const child of getChildren(node)) {
    freePrefixes(child, inScope, free);
  }
}`,
  },
  {
    // Raw content is written wherever its property goes, so it carries the
    // declarations it needs: those in scope for the prefixes its names use.
    name: "selfContained",
    code: `function selfContained(element: XmlElement, scope: Scope): XmlElement {
  const free = new Set<string>();
  freePrefixes(element, new Set(["xml"]), free);
  const declarations: Record<string, string> = {};
  for (const prefix of free) {
    const uri = ownValue(scope, prefix) ?? "";
    if (uri !== "") {
      declarations[prefix === "" ? "xmlns" : "xmlns:" + prefix] = uri;
    }
  }
  return Object.keys(declarations).length === 0
    ? element
    : createElement(
        getTagName(element),
        { ...declarations, ...getAttributes(element) },
        getChildren(element),
      );
}`,
  },
  {
    name: "rawChildren",
    code: `function rawChildren(
  element: XmlElement,
  children: readonly Child[],
  scope: Scope,
  consumed: readonly string[],
  includeText: boolean,
): XmlNode[] {
  let next = 0;
  return getChildren(element).flatMap((node): XmlNode[] => {
    if (isXmlText(node)) {
      // Beside elements that other properties read, whitespace is formatting.
      return includeText && (consumed.length === 0 || node["#text"].trim() !== "") ? [node] : [];
    }
    const child = children[next++];
    return child !== undefined && consumed.some((name) => is(child, name))
      ? []
      : [selfContained(node, scope)];
  });
}`,
  },
  {
    // A fault in the options is the caller's and not the document's, so it is
    // not an XmlDataError, and it is reported before the document is read.
    name: "checkOptions",
    code: `function checkOptions(options: XmlReadOptions): void {
  for (const [from, to] of Object.entries(options.namespaceAliases ?? {})) {
    if (to === "") {
      throw new TypeError(
        'Invalid read options: namespaceAliases reads "' +
          from +
          '" as "", and a namespace cannot be read as no namespace',
      );
    }
  }
  if (options.errors === "report" && options.onReport === undefined) {
    throw new TypeError('Invalid read options: errors: "report" needs onReport');
  }
}`,
  },
  {
    name: "rootOf",
    code: `function rootOf<T>(
  xml: string,
  adapter: XmlAdapter,
  name: string,
  read: Read<T>,
  options: XmlReadOptions,
): T {
  checkOptions(options);
  const [root] = adapter.parse(xml);
  const scope = scopeOf(root, XML_SCOPE);
  const reading = readingOf(options, scope);
  return matches(root, scope, name, reading)
    ? read(root, "/" + localName(name), scope, reading)
    : fail("/", "expected root <" + name + ">, got <" + getTagName(root) + ">");
}`,
  },
  {
    name: "textNodes",
    code: `function textNodes(value: string): XmlNode[] {
  return value === "" ? [] : [createText(value)];
}`,
  },
  {
    name: "nilElement",
    code: `function nilElement(name: string): XmlElement {
  return createElement(name, { "xsi:nil": "true" }, []);
}`,
  },
  ...PATH_HELPERS,
  ...REPORT_HELPERS,
  ...RECOVERY_HELPERS,
  ...OPEN_GROUP_HELPERS,
  ...PREFIX_HELPERS,
  ...DECLARATION_HELPERS,
];

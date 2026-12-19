import path from "node:path";

import type { EmitOptions } from "../types.js";
import type {
  DocumentModel,
  FieldModel,
  Namespace,
  ScalarType,
  TypeModel,
  ValueType,
} from "./model.js";
import { namespacesOf } from "./model.js";

/**
 * Runtime helpers, emitted in this order when (transitively) referenced.
 *
 * Expected element names are either literal tag names, compared as written,
 * or Clark names (`{namespace-uri}local`), resolved against the in-scope
 * namespace declarations.
 */
const HELPERS: readonly { readonly name: string; readonly code: string }[] = [
  { name: "Scalar", code: "type Scalar<T> = (text: string, path: string) => T;" },
  { name: "Scope", code: "type Scope = Readonly<Record<string, string>>;" },
  {
    name: "Read",
    code: "type Read<T> = (element: XmlElement, path: string, scope: Scope) => T;",
  },
  {
    name: "Child",
    code: `interface Child {
  readonly element: XmlElement;
  readonly scope: Scope;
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
  throw new Error(path + ": " + message);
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
    name: "scalarNumber",
    code: `const scalarNumber: Scalar<number> = (text, path) => {
  const value = Number(text);
  return text.trim() === "" || Number.isNaN(value)
    ? fail(path, 'expected a number, got "' + text + '"')
    : value;
};`,
  },
  {
    name: "scalarBoolean",
    code: `const scalarBoolean: Scalar<boolean> = (text, path) => {
  if (text === "true" || text === "1") {
    return true;
  }
  if (text === "false" || text === "0") {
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
    const value = Number(text);
    return text.trim() === "" || Number.isNaN(value)
      ? fail(path, "expected a number or one of " + quoted(values) + ', got "' + text + '"')
      : value;
  };
}`,
  },
  {
    name: "scopeOf",
    code: `function scopeOf(element: XmlElement, parent: Scope): Scope {
  let scope = parent;
  for (const [name, value] of Object.entries(getAttributes(element))) {
    if (name === "xmlns") {
      scope = { ...scope, "": value };
    } else if (name.startsWith("xmlns:")) {
      scope = { ...scope, [name.slice(6)]: value };
    }
  }
  return scope;
}`,
  },
  {
    name: "matches",
    code: `function matches(element: XmlElement, scope: Scope, name: string): boolean {
  const tag = getTagName(element);
  if (!name.startsWith("{")) {
    return tag === name;
  }
  const colon = tag.indexOf(":");
  const prefix = colon === -1 ? "" : tag.slice(0, colon);
  return "{" + (scope[prefix] ?? "") + "}" + tag.slice(colon + 1) === name;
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
  return getChildren(element)
    .map((node) => (isXmlText(node) ? node["#text"] : ""))
    .join("");
}`,
  },
  {
    name: "childElements",
    code: `function childElements(element: XmlElement, scope: Scope, names: readonly string[]): Child[] {
  return getChildren(element).flatMap((node): Child[] => {
    if (isXmlText(node)) {
      return [];
    }
    const childScope = scopeOf(node, scope);
    const name = names.find((candidate) => matches(node, childScope, candidate));
    return name === undefined ? [] : [{ element: node, scope: childScope, name }];
  });
}`,
  },
  {
    name: "tokens",
    code: `function tokens<T>(read: Scalar<T>): Scalar<T[]> {
  return (text, path) =>
    text
      .split(/[ \\t\\r\\n]+/)
      .filter((token) => token !== "")
      .map((token, index) => read(token, path + "[" + index + "]"));
}`,
  },
  {
    name: "attribute",
    code: `function attribute<T>(
  element: XmlElement,
  name: string,
  path: string,
  read: Scalar<T>,
): T | undefined {
  const raw = getAttributes(element)[name];
  return raw === undefined ? undefined : read(raw, path + "/@" + name);
}`,
  },
  {
    name: "otherAttributes",
    code: `function otherAttributes(element: XmlElement, declared: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    Object.entries(getAttributes(element)).filter(([name]) => !declared.includes(name)),
  );
}`,
  },
  {
    name: "attributeName",
    code: `function attributeName(name: string, scope: Scope): string {
  const colon = name.indexOf(":");
  return colon === -1 ? name : "{" + (scope[name.slice(0, colon)] ?? "") + "}" + name.slice(colon + 1);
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
): T | undefined {
  const found = Object.entries(getAttributes(element)).find(
    ([raw]) => raw.includes(":") && attributeName(raw, scope) === name,
  );
  return found === undefined ? undefined : read(found[1], path);
}`,
  },
  {
    name: "otherQualifiedAttributes",
    code: `function otherQualifiedAttributes(
  element: XmlElement,
  scope: Scope,
  declared: readonly string[],
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(getAttributes(element)).filter(
      ([name]) => !declared.includes(name) && !declared.includes(attributeName(name, scope)),
    ),
  );
}`,
  },
  {
    name: "xsiTypeOf",
    code: `function xsiTypeOf(element: XmlElement, scope: Scope): string | undefined {
  const found = Object.entries(getAttributes(element)).find(
    ([raw]) => attributeName(raw, scope) === "{http://www.w3.org/2001/XMLSchema-instance}type",
  );
  if (found === undefined) {
    return undefined;
  }
  const value = found[1].trim();
  const colon = value.indexOf(":");
  const uri = scope[colon === -1 ? "" : value.slice(0, colon)] ?? "";
  return uri === "" ? value.slice(colon + 1) : "{" + uri + "}" + value.slice(colon + 1);
}`,
  },
  {
    name: "byXsiType",
    code: `function byXsiType<T>(
  fallback: Read<T> | undefined,
  readers: Readonly<Record<string, Read<T>>>,
): Read<T> {
  return (element, path, scope) => {
    const type = xsiTypeOf(element, scope);
    const read = type === undefined ? fallback : readers[type];
    if (read === undefined) {
      return fail(path, type === undefined ? "missing xsi:type" : 'unknown xsi:type "' + type + '"');
    }
    return read(element, path, scope);
  };
}`,
  },
  {
    name: "optionalText",
    code: `function optionalText<T>(element: XmlElement, path: string, read: Scalar<T>): T | undefined {
  const text = textOf(element);
  return text === "" ? undefined : read(text, path);
}`,
  },
  {
    name: "scalarElement",
    code: `function scalarElement<T>(read: Scalar<T>): Read<T> {
  return (element, path) => read(textOf(element), path);
}`,
  },
  {
    name: "one",
    code: `function one<T>(
  element: XmlElement,
  path: string,
  scope: Scope,
  name: string,
  read: Read<T>,
): T | undefined {
  const found = childElements(element, scope, [name]);
  if (found.length > 1) {
    return fail(path, "expected at most one <" + localName(name) + ">, found " + found.length);
  }
  const [first] = found;
  return first === undefined
    ? undefined
    : read(first.element, path + "/" + localName(name), first.scope);
}`,
  },
  {
    name: "many",
    code: `function many<T>(
  element: XmlElement,
  path: string,
  scope: Scope,
  name: string,
  read: Read<T>,
): T[] {
  return childElements(element, scope, [name]).map((child, index) =>
    read(child.element, path + "/" + localName(name) + "[" + index + "]", child.scope),
  );
}`,
  },
  {
    name: "choice",
    code: `function choice<T>(
  element: XmlElement,
  path: string,
  scope: Scope,
  readers: Readonly<Record<string, Read<T>>>,
): T[] {
  return childElements(element, scope, Object.keys(readers)).map((child, index) => {
    const read = readers[child.name] ?? fail(path, "no reader for " + child.name);
    return read(child.element, path + "/" + localName(child.name) + "[" + index + "]", child.scope);
  });
}`,
  },
  {
    name: "oneOf",
    code: `function oneOf<T>(
  element: XmlElement,
  path: string,
  scope: Scope,
  readers: Readonly<Record<string, Read<T>>>,
): T | undefined {
  const names = Object.keys(readers);
  const found = childElements(element, scope, names);
  if (found.length > 1) {
    return fail(
      path,
      "expected at most one of " +
        names.map((name) => "<" + localName(name) + ">").join(", ") +
        ", found " +
        found.length,
    );
  }
  const [first] = found;
  const read = first === undefined ? undefined : readers[first.name];
  return first === undefined || read === undefined
    ? undefined
    : read(first.element, path + "/" + localName(first.name), first.scope);
}`,
  },
  {
    name: "mixed",
    code: `function mixed<T>(
  element: XmlElement,
  path: string,
  scope: Scope,
  readers: Readonly<Record<string, Read<T>>>,
): (string | T)[] {
  const names = Object.keys(readers);
  let index = 0;
  return getChildren(element).flatMap((node): (string | T)[] => {
    if (isXmlText(node)) {
      return [node["#text"]];
    }
    const childScope = scopeOf(node, scope);
    const name = names.find((candidate) => matches(node, childScope, candidate));
    const read = name === undefined ? undefined : readers[name];
    return name === undefined || read === undefined
      ? []
      : [read(node, path + "/" + localName(name) + "[" + index++ + "]", childScope)];
  });
}`,
  },
  {
    name: "rawChildren",
    code: `function rawChildren(
  element: XmlElement,
  scope: Scope,
  consumed: readonly string[],
  includeText: boolean,
): XmlNode[] {
  return getChildren(element).filter((node) => {
    if (isXmlText(node)) {
      return includeText;
    }
    const childScope = scopeOf(node, scope);
    return !consumed.some((name) => matches(node, childScope, name));
  });
}`,
  },
  {
    name: "rootOf",
    code: `function rootOf<T>(document: XmlDocument, name: string, read: Read<T>): T {
  const [root] = document;
  const scope = scopeOf(root, XML_SCOPE);
  return matches(root, scope, name)
    ? read(root, "/" + localName(name), scope)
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
    name: "declareNamespaces",
    code: `function declareNamespaces(
  element: XmlElement,
  declarations: Readonly<Record<string, string>>,
): XmlElement {
  return createElement(
    getTagName(element),
    { ...declarations, ...getAttributes(element) },
    getChildren(element),
  );
}`,
  },
];

const ADAPTER_VALUES: readonly string[] = [
  "createElement",
  "createText",
  "getAttributes",
  "getChildren",
  "getTagName",
  "isXmlText",
];
const ADAPTER_TYPES: readonly string[] = ["XmlAdapter", "XmlDocument", "XmlElement", "XmlNode"];

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function uses(code: string, name: string): boolean {
  // Not preceded by an identifier character or a property-access dot (but a
  // spread's "..." is fine).
  return new RegExp(`(?<![\\w$])(?<![^.]\\.)${name.replace("$", "\\$")}\\b`).test(code);
}

/**
 * Whether `code` needs a helper. Functions count only when called (`name(` or
 * `name<`), so words in error messages, such as "one" in "at most one of", do not.
 */
function references(code: string, helper: (typeof HELPERS)[number]): boolean {
  return helper.code.startsWith("function ")
    ? new RegExp(`(?<![\\w$])(?<![^.]\\.)${helper.name}[(<]`).test(code)
    : uses(code, helper.name);
}

function key(property: string): string {
  return IDENTIFIER.test(property) ? property : JSON.stringify(property);
}

function access(object: string, property: string): string {
  return IDENTIFIER.test(property)
    ? `${object}.${property}`
    : `${object}[${JSON.stringify(property)}]`;
}

/** The name a reader matches: a Clark name for an element in a namespace. */
function readName(namespace: Namespace | undefined, local: string): string {
  return namespace === undefined ? local : `{${namespace.uri}}${local}`;
}

/** The qualified name a writer emits. */
function writeName(namespace: Namespace | undefined, local: string): string {
  return namespace === undefined ? local : `${namespace.prefix}:${local}`;
}

/** An expression for the XML text of a scalar value. */
function scalarText(type: ScalarType, value: string): string {
  return type.kind === "tokens" ? `${value}.map(String).join(" ")` : `String(${value})`;
}

function scalarReader(type: ScalarType): string {
  switch (type.kind) {
    case "string":
      return "scalarString";
    case "number":
      return "scalarNumber";
    case "boolean":
      return "scalarBoolean";
    case "enum":
      return type.allowNumber
        ? `scalarEnumOrNumber(${JSON.stringify(type.values)})`
        : `scalarEnum(${JSON.stringify(type.values)})`;
    case "tokens":
      return `tokens(${scalarReader(type.item)})`;
  }
}

function elementReader(type: ValueType): string {
  return type.kind === "object" ? `read${type.name}` : `scalarElement(${scalarReader(type)})`;
}

function elementWriter(type: ValueType, value: string, name: string): string {
  return type.kind === "object"
    ? `write${type.name}(${value}, ${JSON.stringify(name)})`
    : `createElement(${JSON.stringify(name)}, {}, textNodes(${scalarText(type, value)}))`;
}

/** Names `element`, `path` and `scope`, prefixing those the body does not use with `_`. */
function parameters(body: string): string {
  const name = (parameter: string): string => (uses(body, parameter) ? parameter : `_${parameter}`);
  return `${name("element")}: XmlElement, ${name("path")}: string, ${name("scope")}: Scope`;
}

interface EmitContext {
  readonly types: ReadonlyMap<string, TypeModel>;
  readonly typeRef: (typeName: string) => string;
}

function choiceReaders(field: FieldModel & { kind: "choice" }): string {
  const entries = field.members.map(
    (member) =>
      `${JSON.stringify(readName(member.namespace, member.xmlName))}: read${member.typeName}`,
  );
  return `{ ${entries.join(", ")} }`;
}

function emitRead(type: TypeModel, context: EmitContext): string {
  const lines: string[] = [];
  const entries: string[] = [];
  const consumed = type.fields.flatMap((field) => {
    switch (field.kind) {
      case "element":
      case "list":
        return [readName(field.namespace, field.xmlName)];
      case "choice":
        return field.members.map((member) => readName(member.namespace, member.xmlName));
      default:
        return [];
    }
  });
  const declaredAttributes = type.fields.flatMap((field) =>
    field.kind === "attribute" ? [readName(field.namespace, field.xmlName)] : [],
  );
  const qualifiedAttributes = type.fields.some(
    (field) => field.kind === "attribute" && field.namespace !== undefined,
  );
  const hasText = type.fields.some(
    (field) => field.kind === "text" || (field.kind === "choice" && field.text),
  );

  type.fields.forEach((field, index) => {
    const variable = `v${index}`;
    let expression: string;
    let present = `${variable} === undefined`;
    switch (field.kind) {
      case "kind":
        entries.push(`    ${key(field.property)}: ${JSON.stringify(field.value)},`);
        return;
      case "typeName":
        if (!field.optional) {
          entries.push(`    ${key(field.property)}: ${JSON.stringify(field.value)},`);
          return;
        }
        expression = `xsiTypeOf(element, scope) === ${JSON.stringify(readName(field.namespace, field.value))} ? ${JSON.stringify(field.value)} : undefined`;
        break;
      case "typed": {
        const union = field.members.map((member) => context.typeRef(member.typeName)).join(" | ");
        const readers = `{ ${field.members.map((member) => `${JSON.stringify(readName(member.namespace, member.value))}: read${member.typeName}`).join(", ")} }`;
        const reader = `byXsiType<${union}>(${field.fallback === undefined ? "undefined" : `read${field.fallback}`}, ${readers})`;
        const name = JSON.stringify(readName(field.namespace, field.xmlName));
        if (field.repeated) {
          expression = `many(element, path, scope, ${name}, ${reader})`;
          present = `${variable}.length === 0`;
        } else {
          expression = `one(element, path, scope, ${name}, ${reader})`;
          if (!field.optional) {
            expression = `required(${expression}, path + ${JSON.stringify(`/${field.xmlName}`)})`;
          }
        }
        break;
      }
      case "attribute":
        expression =
          field.namespace === undefined
            ? `attribute(element, ${JSON.stringify(field.xmlName)}, path, ${scalarReader(field.type)})`
            : `qualifiedAttribute(element, scope, ${JSON.stringify(readName(field.namespace, field.xmlName))}, path + ${JSON.stringify(`/@${writeName(field.namespace, field.xmlName)}`)}, ${scalarReader(field.type)})`;
        if (!field.optional) {
          expression = `required(${expression}, path + ${JSON.stringify(`/@${writeName(field.namespace, field.xmlName)}`)})`;
        }
        break;
      case "anyAttribute":
        expression = qualifiedAttributes
          ? `otherQualifiedAttributes(element, scope, ${JSON.stringify(declaredAttributes)})`
          : `otherAttributes(element, ${JSON.stringify(declaredAttributes)})`;
        present = `Object.keys(${variable}).length === 0`;
        break;
      case "text":
        expression = field.optional
          ? `optionalText(element, path, ${scalarReader(field.type)})`
          : `${scalarReader(field.type)}(textOf(element), path)`;
        break;
      case "any":
        expression = `rawChildren(element, scope, ${JSON.stringify(consumed)}, ${String(!hasText)})`;
        present = `${variable}.length === 0`;
        break;
      case "element": {
        const name = JSON.stringify(readName(field.namespace, field.xmlName));
        if (field.repeated) {
          expression = `many(element, path, scope, ${name}, ${elementReader(field.type)})`;
          present = `${variable}.length === 0`;
        } else {
          expression = `one(element, path, scope, ${name}, ${elementReader(field.type)})`;
          if (!field.optional) {
            expression = `required(${expression}, path + ${JSON.stringify(`/${field.xmlName}`)})`;
          }
        }
        break;
      }
      case "list":
        expression = `one(element, path, scope, ${JSON.stringify(readName(field.namespace, field.xmlName))}, (list, listPath, listScope) => many(list, listPath, listScope, ${JSON.stringify(readName(field.namespace, field.itemName))}, ${elementReader(field.type)}))`;
        if (!field.optional) {
          expression = `${expression} ?? []`;
        }
        break;
      case "choice": {
        const union = [
          ...(field.text ? ["string"] : []),
          ...field.members.map((member) => context.typeRef(member.typeName)),
        ].join(" | ");
        if (field.text) {
          expression = `mixed<${union}>(element, path, scope, ${choiceReaders(field)})`;
          present = `${variable}.length === 0`;
        } else if (field.repeated) {
          expression = `choice<${union}>(element, path, scope, ${choiceReaders(field)})`;
          present = `${variable}.length === 0`;
        } else {
          expression = `oneOf<${union}>(element, path, scope, ${choiceReaders(field)})`;
          if (!field.optional) {
            expression = `required(${expression}, path)`;
          }
        }
        break;
      }
    }
    lines.push(`  const ${variable} = ${expression};`);
    entries.push(
      field.optional
        ? `    ...(${present} ? {} : { ${key(field.property)}: ${variable} }),`
        : `    ${key(field.property)}: ${variable},`,
    );
  });
  const body = type.isClass
    ? [...lines, `  return new ${context.typeRef(type.name)}({`, ...entries, "  });"].join("\n")
    : [...lines, "  return {", ...entries, "  };"].join("\n");
  return [
    `function read${type.name}(${parameters(body)}): ${context.typeRef(type.name)} {`,
    body,
    "}",
  ].join("\n");
}

function emitChoiceWrite(field: FieldModel & { kind: "choice" }): string {
  const cases = field.members.flatMap((member) => [
    `      case ${JSON.stringify(member.xmlName)}:`,
    `        children.push(write${member.typeName}(item, ${JSON.stringify(writeName(member.namespace, member.xmlName))}));`,
    "        break;",
  ]);
  return [`    switch (${access("item", field.discriminant)}) {`, ...cases, "    }"].join("\n");
}

function emitTypedWrite(field: FieldModel & { kind: "typed" }): string {
  const name = JSON.stringify(writeName(field.namespace, field.xmlName));
  const cases = field.members.flatMap((member) => [
    ...(member.typeName === field.fallback ? ["      case undefined:"] : []),
    `      case ${JSON.stringify(member.value)}:`,
    `        children.push(write${member.typeName}(item, ${name}));`,
    "        break;",
  ]);
  return [`    switch (${access("item", field.discriminant)}) {`, ...cases, "    }"].join("\n");
}

/** Statements writing one field; `value` is an expression of the field's value. */
function emitFieldWrite(field: FieldModel, value: string): string | undefined {
  switch (field.kind) {
    case "kind":
      return undefined;
    case "typeName":
      return `attributes["xsi:type"] = ${JSON.stringify(writeName(field.namespace, field.value))};`;
    case "typed":
      return field.repeated
        ? `for (const item of ${value}) {\n${emitTypedWrite(field)}\n  }`
        : `{\n    const item = ${value};\n${emitTypedWrite(field)}\n  }`;
    case "attribute":
      return `attributes[${JSON.stringify(writeName(field.namespace, field.xmlName))}] = ${scalarText(field.type, value)};`;
    case "anyAttribute":
      return `Object.assign(attributes, ${value});`;
    case "text":
      return `children.push(...textNodes(${scalarText(field.type, value)}));`;
    case "any":
      return `children.push(...${value});`;
    case "element": {
      const name = writeName(field.namespace, field.xmlName);
      return field.repeated
        ? `for (const item of ${value}) {\n    children.push(${elementWriter(field.type, "item", name)});\n  }`
        : `children.push(${elementWriter(field.type, value, name)});`;
    }
    case "list":
      return `children.push(createElement(${JSON.stringify(writeName(field.namespace, field.xmlName))}, {}, ${value}.map((item) => ${elementWriter(field.type, "item", writeName(field.namespace, field.itemName))})));`;
    case "choice":
      if (field.text) {
        return `for (const item of ${value}) {\n    if (typeof item === "string") {\n      children.push(...textNodes(item));\n      continue;\n    }\n${emitChoiceWrite(field)}\n  }`;
      }
      return field.repeated
        ? `for (const item of ${value}) {\n${emitChoiceWrite(field)}\n  }`
        : `{\n    const item = ${value};\n${emitChoiceWrite(field)}\n  }`;
  }
}

function indent(code: string): string {
  return code.replaceAll("\n", "\n  ");
}

function emitWrite(type: TypeModel, context: EmitContext): string {
  // Text first, then the rest in declaration order, with unmatched attributes
  // after the declared ones.
  const ordered = [
    ...type.fields.filter((field) => field.kind === "text"),
    ...type.fields.filter((field) => field.kind !== "text" && field.kind !== "anyAttribute"),
    ...type.fields.filter((field) => field.kind === "anyAttribute"),
  ];
  const lines = ordered.flatMap((field) => {
    const value = access("value", field.property);
    const statement = emitFieldWrite(field, value);
    if (statement === undefined) {
      return [];
    }
    return field.optional
      ? [`  if (${value} !== undefined) {\n    ${indent(statement)}\n  }`]
      : [`  ${statement}`];
  });
  const usesValue = lines.length > 0;
  return [
    `function write${type.name}(${usesValue ? "value" : "_value"}: ${context.typeRef(type.name)}, name: string): XmlElement {`,
    "  const attributes: Record<string, string> = {};",
    "  const children: XmlNode[] = [];",
    ...lines,
    "  return createElement(name, attributes, children);",
    "}",
  ].join("\n");
}

function emitRoot(
  type: TypeModel,
  rootName: string,
  context: EmitContext,
  declarations: Readonly<Record<string, string>>,
): string {
  const typeRef = context.typeRef(type.name);
  const written = `write${type.name}(value, ${JSON.stringify(writeName(type.namespace, rootName))})`;
  const element =
    Object.keys(declarations).length === 0
      ? written
      : `declareNamespaces(${written}, ${JSON.stringify(declarations)})`;
  return [
    `/** Parses a \`<${writeName(type.namespace, rootName)}>\` document. */`,
    `export function parse${type.name}(xml: string, adapter: XmlAdapter): ${typeRef} {`,
    `  return rootOf(adapter.parse(xml), ${JSON.stringify(readName(type.namespace, rootName))}, read${type.name});`,
    "}",
    "",
    `/** Builds a \`<${writeName(type.namespace, rootName)}>\` document. */`,
    `export function build${type.name}(value: ${typeRef}, adapter: XmlAdapter): string {`,
    `  return adapter.serialize([${element}]);`,
    "}",
  ].join("\n");
}

function moduleSpecifier(from: string, to: string, extension: string): string {
  const relative = path
    .relative(path.dirname(from), to)
    .split(path.sep)
    .join("/")
    .replace(/\.(?:d\.)?[mc]?tsx?$/, extension);
  return relative.startsWith(".") ? relative : `./${relative}`;
}

function namespaceFor(fileName: string, taken: Set<string>): string {
  const base = `$${path
    .basename(fileName)
    .replace(/\..*$/, "")
    .replace(/[^\w$]/g, "_")}`;
  let candidate = base;
  for (let suffix = 2; taken.has(candidate); suffix++) {
    candidate = `${base}${suffix}`;
  }
  taken.add(candidate);
  return candidate;
}

/** Emits a TypeScript module with `parse<Root>`/`build<Root>` functions for each root. */
export function emit(model: DocumentModel, options: EmitOptions): string {
  const extension = options.importExtension ?? ".js";
  const adapterModule = options.adapterModule ?? "@xmlez/adapter";
  const types = model.types.toSorted((a, b) => a.name.localeCompare(b.name));

  const files = [...new Set(types.map((type) => type.fileName))].toSorted();
  const taken = new Set<string>();
  const importNames = new Map(files.map((file) => [file, namespaceFor(file, taken)]));
  const byName = new Map(types.map((type) => [type.name, type]));
  const context: EmitContext = {
    types: byName,
    typeRef: (typeName) => {
      const type = byName.get(typeName);
      return type === undefined ? typeName : `${importNames.get(type.fileName) ?? ""}.${typeName}`;
    },
  };
  const declarations: Record<string, string> = {};
  // Types' own namespaces first, so that a root's comes before its children's.
  for (const namespace of [
    ...types.flatMap((type) => (type.namespace === undefined ? [] : [type.namespace])),
    ...types.flatMap(namespacesOf),
  ]) {
    declarations[`xmlns:${namespace.prefix}`] ??= namespace.uri;
  }

  const body = [
    ...types.flatMap((type) => [emitRead(type, context), emitWrite(type, context)]),
    ...types.flatMap((type) => {
      const rootName = model.roots.get(type.name);
      return rootName === undefined ? [] : [emitRoot(type, rootName, context, declarations)];
    }),
  ].join("\n\n");

  // Include helpers referenced by the body or by other included helpers.
  const included = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    const code = [body, ...HELPERS.filter((h) => included.has(h.name)).map((h) => h.code)].join(
      "\n",
    );
    for (const helper of HELPERS) {
      if (!included.has(helper.name) && references(code, helper)) {
        included.add(helper.name);
        changed = true;
      }
    }
  }
  const helpers = HELPERS.filter((helper) => included.has(helper.name)).map((h) => h.code);
  const code = [...helpers, body].join("\n\n");

  const adapterImports = [
    ...ADAPTER_VALUES.filter((name) => uses(code, name)),
    ...ADAPTER_TYPES.filter((name) => uses(code, name)).map((name) => `type ${name}`),
  ];
  const imports = [
    `import { ${adapterImports.join(", ")} } from ${JSON.stringify(adapterModule)};`,
    // Files with classes are imported as values, since readers construct them.
    ...files.map(
      (file) =>
        `import ${types.some((type) => type.fileName === file && type.isClass) ? "" : "type "}* as ${importNames.get(file) ?? ""} from ${JSON.stringify(moduleSpecifier(options.outFile, file, extension))};`,
    ),
  ];

  return ["// Generated by @xmlez/xml-docs. Do not edit.", ...imports, "", code, ""].join("\n");
}

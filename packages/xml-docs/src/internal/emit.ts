import path from "node:path";

import type { EmitOptions } from "../types.js";
import type { DocumentModel, FieldModel, ScalarType, TypeModel, ValueType } from "./model.js";

/** Runtime helpers, emitted in this order when (transitively) referenced. */
const HELPERS: readonly { readonly name: string; readonly code: string }[] = [
  { name: "Scalar", code: "type Scalar<T> = (text: string, path: string) => T;" },
  { name: "Read", code: "type Read<T> = (element: XmlElement, path: string) => T;" },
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
    name: "scalarEnum",
    code: `function scalarEnum<const T extends string>(values: readonly T[]): Scalar<T> {
  return (text, path) =>
    values.find((value) => value === text) ??
    fail(
      path,
      "expected one of " +
        values.map((value) => '"' + value + '"').join(", ") +
        ', got "' +
        text +
        '"',
    );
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
    code: `function childElements(element: XmlElement, name: string): XmlElement[] {
  return getChildren(element).filter(
    (node): node is XmlElement => !isXmlText(node) && getTagName(node) === name,
  );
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
    code: `function one<T>(element: XmlElement, name: string, path: string, read: Read<T>): T | undefined {
  const found = childElements(element, name);
  if (found.length > 1) {
    return fail(path, "expected at most one <" + name + ">, found " + found.length);
  }
  const [first] = found;
  return first === undefined ? undefined : read(first, path + "/" + name);
}`,
  },
  {
    name: "many",
    code: `function many<T>(element: XmlElement, name: string, path: string, read: Read<T>): T[] {
  return childElements(element, name).map((child, index) =>
    read(child, path + "/" + name + "[" + index + "]"),
  );
}`,
  },
  {
    name: "rootOf",
    code: `function rootOf<T>(document: XmlDocument, name: string, read: Read<T>): T {
  const actual = getTagName(document[0]);
  return actual === name
    ? read(document[0], "/" + name)
    : fail("/", "expected root <" + name + ">, got <" + actual + ">");
}`,
  },
  {
    name: "textNodes",
    code: `function textNodes(value: string): XmlNode[] {
  return value === "" ? [] : [createText(value)];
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
  return new RegExp(`(?<![\\w$.])${name.replace("$", "\\$")}\\b`).test(code);
}

function key(property: string): string {
  return IDENTIFIER.test(property) ? property : JSON.stringify(property);
}

function access(object: string, property: string): string {
  return IDENTIFIER.test(property)
    ? `${object}.${property}`
    : `${object}[${JSON.stringify(property)}]`;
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
      return `scalarEnum(${JSON.stringify(type.values)})`;
  }
}

function elementReader(type: ValueType): string {
  return type.kind === "object" ? `read${type.name}` : `scalarElement(${scalarReader(type)})`;
}

function elementWriter(type: ValueType, value: string, name: string): string {
  return type.kind === "object"
    ? `write${type.name}(${value}, ${JSON.stringify(name)})`
    : `createElement(${JSON.stringify(name)}, {}, textNodes(String(${value})))`;
}

function emitRead(type: TypeModel, typeRef: string): string {
  const lines: string[] = [];
  const entries: string[] = [];
  type.fields.forEach((field, index) => {
    const variable = `v${index}`;
    const name = "xmlName" in field ? JSON.stringify(field.xmlName) : "";
    const childPath = `path + ${JSON.stringify(`/${"xmlName" in field ? field.xmlName : ""}`)}`;
    let expression: string;
    let present = `${variable} === undefined`;
    switch (field.kind) {
      case "attribute":
        expression = `attribute(element, ${name}, path, ${scalarReader(field.type)})`;
        if (!field.optional) {
          expression = `required(${expression}, path + ${JSON.stringify(`/@${field.xmlName}`)})`;
        }
        break;
      case "text":
        expression = field.optional
          ? `optionalText(element, path, ${scalarReader(field.type)})`
          : `${scalarReader(field.type)}(textOf(element), path)`;
        break;
      case "element":
        if (field.repeated) {
          expression = `many(element, ${name}, path, ${elementReader(field.type)})`;
          present = `${variable}.length === 0`;
        } else {
          expression = `one(element, ${name}, path, ${elementReader(field.type)})`;
          if (!field.optional) {
            expression = `required(${expression}, ${childPath})`;
          }
        }
        break;
      case "list":
        expression = `one(element, ${name}, path, (list, listPath) => many(list, ${JSON.stringify(field.itemName)}, listPath, ${elementReader(field.type)}))`;
        if (!field.optional) {
          expression = `${expression} ?? []`;
        }
        break;
    }
    lines.push(`  const ${variable} = ${expression};`);
    entries.push(
      field.optional
        ? `    ...(${present} ? {} : { ${key(field.property)}: ${variable} }),`
        : `    ${key(field.property)}: ${variable},`,
    );
  });
  return [
    `function read${type.name}(element: XmlElement, path: string): ${typeRef} {`,
    ...lines,
    "  return {",
    ...entries,
    "  };",
    "}",
  ].join("\n");
}

function emitFieldWrite(field: FieldModel, value: string): string {
  switch (field.kind) {
    case "attribute":
      return `attributes[${JSON.stringify(field.xmlName)}] = String(${value});`;
    case "text":
      return `children.push(...textNodes(String(${value})));`;
    case "element":
      return field.repeated
        ? `for (const item of ${value}) {\n      children.push(${elementWriter(field.type, "item", field.xmlName)});\n    }`
        : `children.push(${elementWriter(field.type, value, field.xmlName)});`;
    case "list":
      return `children.push(createElement(${JSON.stringify(field.xmlName)}, {}, ${value}.map((item) => ${elementWriter(field.type, "item", field.itemName)})));`;
  }
}

function emitWrite(type: TypeModel, typeRef: string): string {
  // Text first, then attributes and elements in declaration order.
  const ordered = [
    ...type.fields.filter((field) => field.kind === "text"),
    ...type.fields.filter((field) => field.kind !== "text"),
  ];
  const lines = ordered.map((field) => {
    const value = access("value", field.property);
    const statement = emitFieldWrite(field, value);
    return field.optional
      ? `  if (${value} !== undefined) {\n    ${statement}\n  }`
      : `  ${statement.replaceAll("\n    ", "\n  ")}`;
  });
  return [
    `function write${type.name}(value: ${typeRef}, name: string): XmlElement {`,
    "  const attributes: Record<string, string> = {};",
    "  const children: XmlNode[] = [];",
    ...lines,
    "  return createElement(name, attributes, children);",
    "}",
  ].join("\n");
}

function emitRoot(typeName: string, rootName: string, typeRef: string): string {
  const name = JSON.stringify(rootName);
  return [
    `/** Parses a \`<${rootName}>\` document. */`,
    `export function parse${typeName}(xml: string, adapter: XmlAdapter): ${typeRef} {`,
    `  return rootOf(adapter.parse(xml), ${name}, read${typeName});`,
    "}",
    "",
    `/** Builds a \`<${rootName}>\` document. */`,
    `export function build${typeName}(value: ${typeRef}, adapter: XmlAdapter): string {`,
    `  return adapter.serialize([write${typeName}(value, ${name})]);`,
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
  const namespaces = new Map(files.map((file) => [file, namespaceFor(file, taken)]));
  const typeRef = (type: TypeModel): string =>
    `${namespaces.get(type.fileName) ?? ""}.${type.name}`;

  const body = [
    ...types.flatMap((type) => [emitRead(type, typeRef(type)), emitWrite(type, typeRef(type))]),
    ...types.flatMap((type) => {
      const rootName = model.roots.get(type.name);
      return rootName === undefined ? [] : [emitRoot(type.name, rootName, typeRef(type))];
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
      if (!included.has(helper.name) && uses(code, helper.name)) {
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
    ...files.map(
      (file) =>
        `import type * as ${namespaces.get(file) ?? ""} from ${JSON.stringify(moduleSpecifier(options.outFile, file, extension))};`,
    ),
  ];

  return ["// Generated by @xmlez/xml-docs. Do not edit.", ...imports, "", code, ""].join("\n");
}

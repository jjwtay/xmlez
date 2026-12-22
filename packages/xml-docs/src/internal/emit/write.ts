/** Emits a type's writer function. */

import type { FieldModel, TypeModel } from "../model.js";
import { access, writeName } from "./names.js";
import { uses } from "./usage.js";
import { elementWriter, scalarText } from "./scalars.js";
import type { EmitContext } from "./context.js";

function emitChoiceWrite(field: FieldModel & { kind: "choice" }): string {
  const cases = field.members.flatMap((member) => [
    `      case ${JSON.stringify(member.kind)}:`,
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
  const choose = [`    switch (${access("item", field.discriminant)}) {`, ...cases, "    }"];
  return field.nillable
    ? [
        "    if (item === null) {",
        `      children.push(nilElement(${name}));`,
        "    } else {",
        ...choose.map((line) => `  ${line}`),
        "    }",
      ].join("\n")
    : choose.join("\n");
}

/** Statements writing one field; `value` is an expression of the field's value. */
function emitFieldWrite(field: FieldModel, value: string, marks: boolean): string | undefined {
  switch (field.kind) {
    case "kind":
      return undefined;
    case "typeName":
      return `attributes[${JSON.stringify(`${marks ? "{type}" : ""}xsi:type`)}] = ${JSON.stringify(writeName(field.namespace, field.value))};`;
    case "typed":
      return field.repeated
        ? `for (const item of ${value}) {\n${emitTypedWrite(field)}\n  }`
        : `{\n    const item = ${value};\n${emitTypedWrite(field)}\n  }`;
    case "attribute":
      return `attributes[${JSON.stringify(writeName(field.namespace, field.xmlName))}] = ${scalarText(field.type, value)};`;
    case "anyAttribute":
      return `Object.assign(attributes, ${marks ? `keptAttributes(${value})` : value});`;
    case "text":
      return `children.push(...textNodes(${scalarText(field.type, value)}));`;
    case "any":
      return `children.push(...${marks ? `rawNodes(${value})` : value});`;
    case "element": {
      const name = writeName(field.namespace, field.xmlName);
      const write = (item: string): string =>
        field.nillable
          ? `${item} === null ? nilElement(${JSON.stringify(name)}) : ${elementWriter(field.type, item, name)}`
          : elementWriter(field.type, item, name);
      return field.repeated
        ? `for (const item of ${value}) {\n    children.push(${write("item")});\n  }`
        : `children.push(${write(value)});`;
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

export function emitWrite(type: TypeModel, context: EmitContext): string {
  // Text first, then the rest in declaration order, with unmatched attributes
  // after the declared ones.
  const ordered = [
    ...type.fields.filter((field) => field.kind === "text"),
    ...type.fields.filter((field) => field.kind !== "text" && field.kind !== "anyAttribute"),
    ...type.fields.filter((field) => field.kind === "anyAttribute"),
  ];
  const lines = ordered.flatMap((field) => {
    const value = access("value", field.property);
    const statement = emitFieldWrite(field, value, context.marks);
    if (statement === undefined) {
      return [];
    }
    return field.optional
      ? [`  if (${value} !== undefined) {\n    ${indent(statement)}\n  }`]
      : [`  ${statement}`];
  });
  // A type with only a required `@xmlType` writes a constant.
  const usesValue = uses(lines.join("\n"), "value");
  return [
    `function write${type.name}(${usesValue ? "value" : "_value"}: ${context.typeRef(type.name)}, name: string): XmlElement {`,
    "  const attributes: Record<string, string> = {};",
    "  const children: XmlNode[] = [];",
    ...lines,
    "  return createElement(name, attributes, children);",
    "}",
  ].join("\n");
}

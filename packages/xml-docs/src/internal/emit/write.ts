/** Emits a type's writer function. */

import type { FieldModel, TypeModel } from "../model.js";
import { access, isInherited, writeName } from "./names.js";
import { emitWriters } from "./members.js";
import { uses } from "./usage.js";
import { elementWriter, scalarText } from "./scalars.js";
import type { EmitContext } from "./context.js";

/** How to tell that a value is the nil element, and how to write it; `undefined` when it cannot be. */
function nilWrite(
  field: FieldModel & { kind: "element" | "typed" },
  item: string,
  name: string,
): { readonly test: string; readonly write: string } | undefined {
  if (field.nil !== undefined) {
    const { property, typeName } = field.nil;
    return {
      test: `${JSON.stringify(property)} in ${item}`,
      write: `write${typeName}(${item}, ${name})`,
    };
  }
  return field.nillable ? { test: `${item} === null`, write: `nilElement(${name})` } : undefined;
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
  const nil = nilWrite(field, "item", name);
  return nil !== undefined
    ? [
        `    if (${nil.test}) {`,
        `      children.push(${nil.write});`,
        "    } else {",
        ...choose.map((line) => `  ${line}`),
        "    }",
      ].join("\n")
    : choose.join("\n");
}

/**
 * Statements writing one field; `value` is an expression of the field's value.
 * An assignment, also that of `Object.assign`, would lose an attribute named
 * `__proto__`, and an object literal keeps it. With marks, no kept attribute has
 * that name.
 */
function emitFieldWrite(field: FieldModel, value: string, marks: boolean): string | undefined {
  switch (field.kind) {
    case "kind":
      return undefined;
    case "nil":
      return `attributes["xsi:nil"] = "true";`;
    case "typeName":
      return `attributes[${JSON.stringify(`${marks ? "{type}" : ""}xsi:type`)}] = ${JSON.stringify(writeName(field.namespace, field.value))};`;
    case "typed":
      return field.repeated
        ? `for (const item of ${value}) {\n${emitTypedWrite(field)}\n  }`
        : `{\n    const item = ${value};\n${emitTypedWrite(field)}\n  }`;
    case "attribute": {
      const name = writeName(field.namespace, field.xmlName);
      const text = scalarText(field.type, value);
      return name === "__proto__"
        ? `attributes = { ...attributes, ["__proto__"]: ${text} };`
        : `attributes[${JSON.stringify(name)}] = ${text};`;
    }
    case "anyAttribute":
      return marks
        ? `Object.assign(attributes, keptAttributes(${value}));`
        : `attributes = { ...attributes, ...${value} };`;
    case "text":
      return `children.push(...textNodes(${scalarText(field.type, value)}));`;
    case "any":
      return `children.push(...${marks ? `rawNodes(${value})` : value});`;
    case "element": {
      const name = writeName(field.namespace, field.xmlName);
      const write = (item: string): string => {
        const nil = nilWrite(field, item, JSON.stringify(name));
        const present = elementWriter(field.type, item, name);
        return nil === undefined ? present : `${nil.test} ? ${nil.write} : ${present}`;
      };
      return field.repeated
        ? `for (const item of ${value}) {\n    children.push(${write("item")});\n  }`
        : `children.push(${write(value)});`;
    }
    case "list":
      return `children.push(createElement(${JSON.stringify(writeName(field.namespace, field.xmlName))}, {}, ${value}.map((item) => ${elementWriter(field.type, "item", writeName(field.namespace, field.itemName))})));`;
    case "choice":
      if (field.text) {
        return `for (const item of ${value}) {\n    if (typeof item === "string") {\n      children.push(...textNodes(item));\n      continue;\n    }\n${emitWriters(field.discriminant, field.members)}\n  }`;
      }
      return field.repeated
        ? `for (const item of ${value}) {\n${emitWriters(field.discriminant, field.members)}\n  }`
        : `{\n    const item = ${value};\n${emitWriters(field.discriminant, field.members)}\n  }`;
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
    const declared = isInherited(field.property)
      ? `declares(value, ${JSON.stringify(field.property)}) && `
      : "";
    return field.optional
      ? [`  if (${declared}${value} !== undefined) {\n    ${indent(statement)}\n  }`]
      : [`  ${statement}`];
  });
  // A type with only a required `@xmlType` or an `@xmlNil` writes a constant.
  const body = lines.join("\n");
  const usesValue = uses(body, "value");
  const declare = body.includes("attributes = {") ? "let" : "const";
  return [
    `function write${type.name}(${usesValue ? "value" : "_value"}: ${context.typeRef(type.name)}, name: string): XmlElement {`,
    `  ${declare} attributes: Record<string, string> = {};`,
    "  const children: XmlNode[] = [];",
    ...lines,
    "  return createElement(name, attributes, children);",
    "}",
  ].join("\n");
}

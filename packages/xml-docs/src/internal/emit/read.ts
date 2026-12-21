/** Emits a type's reader function. */

import type { FieldModel, TypeModel } from "../model.js";
import { uses } from "./usage.js";
import { key, readName, writeName } from "./names.js";
import { blankAwareReader, elementReader, rejectsBlank, scalarReader } from "./scalars.js";
import type { EmitContext } from "./context.js";

/** Names the parameters of a reader, prefixing those the body does not use with `_`. */
function parameters(body: string): string {
  const name = (parameter: string): string => (uses(body, parameter) ? parameter : `_${parameter}`);
  return [
    `${name("element")}: XmlElement`,
    `${name("path")}: string`,
    `${name("scope")}: Scope`,
    `${name("options")}: XmlReadOptions`,
  ]
    .map((parameter) => `  ${parameter},\n`)
    .join("");
}

function choiceReaders(field: FieldModel & { kind: "choice" }): string {
  const entries = field.members.map(
    (member) =>
      `${JSON.stringify(readName(member.namespace, member.xmlName))}: read${member.typeName}`,
  );
  return `{ ${entries.join(", ")} }`;
}

export function emitRead(type: TypeModel, context: EmitContext): string {
  const lines: string[] = [];
  const entries: string[] = [];
  const consumed = type.fields.flatMap((field) => {
    switch (field.kind) {
      case "element":
      case "list":
      case "typed":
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
        expression = `xsiTypeOf(element, scope, options) === ${JSON.stringify(readName(field.namespace, field.value))} ? ${JSON.stringify(field.value)} : undefined`;
        break;
      case "typed": {
        const union = field.members.map((member) => context.typeRef(member.typeName)).join(" | ");
        const readers = `{ ${field.members.map((member) => `${JSON.stringify(readName(member.namespace, member.value))}: read${member.typeName}`).join(", ")} }`;
        const byType = `byXsiType<${union}>(${field.fallback === undefined ? "undefined" : `read${field.fallback}`}, ${readers})`;
        const reader = field.nillable ? `nillable(${byType})` : byType;
        const name = JSON.stringify(readName(field.namespace, field.xmlName));
        if (field.repeated) {
          expression = `many(element, path, scope, ${name}, ${reader}, options)`;
          present = `${variable}.length === 0`;
        } else {
          expression = `one(element, path, scope, ${name}, ${reader}, options)`;
          if (!field.optional) {
            expression = `required(${expression}, path + ${JSON.stringify(`/${field.xmlName}`)})`;
          }
        }
        break;
      }
      case "attribute":
        expression =
          field.namespace === undefined
            ? `attribute(element, ${JSON.stringify(field.xmlName)}, path, ${blankAwareReader(field.type)}, options)`
            : `qualifiedAttribute(element, scope, ${JSON.stringify(readName(field.namespace, field.xmlName))}, path + ${JSON.stringify(`/@${writeName(field.namespace, field.xmlName)}`)}, ${blankAwareReader(field.type)}, options)`;
        if (!field.optional) {
          expression = `required(${expression}, path + ${JSON.stringify(`/@${writeName(field.namespace, field.xmlName)}`)})`;
        }
        break;
      case "anyAttribute":
        expression = qualifiedAttributes
          ? `otherQualifiedAttributes(element, scope, ${JSON.stringify(declaredAttributes)}, options)`
          : `otherAttributes(element, ${JSON.stringify(declaredAttributes)})`;
        present = `Object.keys(${variable}).length === 0`;
        break;
      case "text":
        if (field.optional) {
          expression = `optionalText(element, path, ${blankAwareReader(field.type)}, options)`;
        } else if (rejectsBlank(field.type)) {
          expression = `required(${blankAwareReader(field.type)}(textOf(element), path, options), path)`;
        } else {
          expression = `${scalarReader(field.type)}(textOf(element), path, options)`;
        }
        break;
      case "any":
        expression = `rawChildren(element, scope, ${JSON.stringify(consumed)}, ${String(!hasText)}, options)`;
        present = `${variable}.length === 0`;
        break;
      case "element": {
        const name = JSON.stringify(readName(field.namespace, field.xmlName));
        const reader = field.nillable
          ? `nillable(${elementReader(field.type)})`
          : elementReader(field.type);
        if (field.repeated) {
          expression = `many(element, path, scope, ${name}, ${reader}, options)`;
          if (rejectsBlank(field.type)) {
            expression = `present(${expression})`;
          }
          present = `${variable}.length === 0`;
        } else {
          expression = `one(element, path, scope, ${name}, ${reader}, options)`;
          if (!field.optional) {
            expression = `required(${expression}, path + ${JSON.stringify(`/${field.xmlName}`)})`;
          }
        }
        break;
      }
      case "list": {
        const items = `many(list, listPath, listScope, ${JSON.stringify(readName(field.namespace, field.itemName))}, ${elementReader(field.type)}, options)`;
        expression = `one(element, path, scope, ${JSON.stringify(readName(field.namespace, field.xmlName))}, (list, listPath, listScope) => ${rejectsBlank(field.type) ? `present(${items})` : items}, options)`;
        if (!field.optional) {
          expression = `${expression} ?? []`;
        }
        break;
      }
      case "choice": {
        const union = [
          ...(field.text ? ["string"] : []),
          ...field.members.map((member) => context.typeRef(member.typeName)),
        ].join(" | ");
        if (field.text) {
          expression = `mixed<${union}>(element, path, scope, ${choiceReaders(field)}, options)`;
          present = `${variable}.length === 0`;
        } else if (field.repeated) {
          expression = `choice<${union}>(element, path, scope, ${choiceReaders(field)}, options)`;
          present = `${variable}.length === 0`;
        } else {
          expression = `oneOf<${union}>(element, path, scope, ${choiceReaders(field)}, options)`;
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
    `function read${type.name}(\n${parameters(body)}): ${context.typeRef(type.name)} {`,
    body,
    "}",
  ].join("\n");
}

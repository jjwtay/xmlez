/** Round-trip `@xsd*` tags for elements and attributes. */

import { type Attribute, type Element, type SchemaDocument, formatAttributes } from "@xmlez/xsd";
import { pascalCase } from "../text.js";
import type { Context } from "./decl.js";
import { anonymousSimpleType } from "./xsd-simple-tags.js";
import type { GeneratorState } from "./state.js";

export function wrapperXsd(state: GeneratorState): { xsd?: readonly string[] } {
  return state.roundTrip ? { xsd: ["@xsdWrapper"] } : {};
}

/** The attributes of an element as the tags write them; `global` adds those only global elements have. */
export function elementEntries(
  state: GeneratorState,
  node: Element,
  document: SchemaDocument,
  global = true,
  owner = "",
): [string, string][] {
  const entries: [string, string][] = [];
  const add = (key: string, value: string | boolean | undefined): void => {
    if (value !== undefined) {
      entries.push([key, String(value)]);
    }
  };
  if (node.type !== undefined) {
    add("type", state.qnameOf(node.type, document));
  } else if (node.typeDefinition === undefined) {
    add("type", "");
  } else if (node.typeDefinition.kind === "simpleType") {
    add(
      "simpleType",
      anonymousSimpleType(
        state,
        node.typeDefinition,
        document,
        `${owner}${pascalCase(node.name ?? "")}SimpleType`,
      ),
    );
  }
  if (global) {
    add(
      "substitutionGroup",
      node.substitutionGroup
        ?.split(/\s+/)
        .filter(Boolean)
        .map((qname) => state.qnameOf(qname, document))
        .join(" "),
    );
  }
  add("default", node.default);
  add("fixed", node.fixed);
  add("nillable", node.nillable);
  if (global) {
    add("abstract", node.abstract);
    add("final", node.final);
  }
  add("block", node.block);
  return entries;
}

export function localElementXsd(
  state: GeneratorState,
  node: Element,
  context: Context,
): string[] | undefined {
  if (!state.roundTrip) {
    return undefined;
  }
  const entries = elementEntries(state, node, context.document, false, context.owner);
  if (node.form !== undefined) {
    entries.push(["form", node.form]);
  }
  return entries.length === 0 ? [] : [`@xsdAttributes ${formatAttributes(entries)}`];
}

export function globalAttributeEntries(
  state: GeneratorState,
  node: Attribute,
  document: SchemaDocument,
): [string, string][] {
  const entries: [string, string][] = [];
  if (node.simpleType !== undefined) {
    entries.push([
      "simpleType",
      anonymousSimpleType(
        state,
        node.simpleType,
        document,
        `${pascalCase(node.name ?? "")}SimpleType`,
      ),
    ]);
  } else if (node.type !== undefined) {
    entries.push(["type", state.qnameOf(node.type, document)]);
  }
  for (const key of ["default", "fixed"] as const) {
    const value = node[key];
    if (value !== undefined) {
      entries.push([key, value]);
    }
  }
  return entries;
}

export function attributeXsd(
  state: GeneratorState,
  declaration: Attribute,
  group: string | undefined,
  context: Context,
): string[] | undefined {
  if (!state.roundTrip) {
    return undefined;
  }
  const entries: [string, string][] = [];
  if (declaration.ref !== undefined) {
    entries.push(["ref", state.qnameOf(declaration.ref, context.document)]);
  } else if (declaration.simpleType === undefined) {
    entries.push([
      "type",
      declaration.type === undefined ? "" : state.qnameOf(declaration.type, context.document),
    ]);
  } else {
    entries.push([
      "simpleType",
      anonymousSimpleType(
        state,
        declaration.simpleType,
        context.document,
        `${context.owner}${pascalCase(declaration.name ?? "")}SimpleType`,
      ),
    ]);
  }
  for (const key of ["default", "fixed", "form"] as const) {
    const value = declaration[key];
    if (value !== undefined) {
      entries.push([key, value]);
    }
  }
  return [
    ...(entries.length === 0 ? [] : [`@xsdAttributes ${formatAttributes(entries)}`]),
    ...(group === undefined ? [] : [`@xsdAttributeGroup ${state.qname(group, context.document)}`]),
  ];
}

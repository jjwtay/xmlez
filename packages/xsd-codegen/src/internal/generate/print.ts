/** Prints declarations as interfaces, type aliases or classes, with their JSDoc tags. */

import { numberTags } from "../simple.js";
import { jsDoc } from "../text.js";
import { type AliasDecl, type Decl, type ObjectDecl, type Prop, TAG_ORDER } from "./decl.js";
import { schemaTags } from "./schema-tags.js";
import { preferJsonTags } from "./prefer-json.js";
import type { GeneratorState } from "./state.js";

function typeExpression(prop: Prop): string {
  const value =
    prop.members === undefined
      ? prop.type
      : [
          ...(prop.text === true ? ["string"] : []),
          ...prop.members.flatMap(({ types, nilType }) => [
            ...types,
            ...(nilType === undefined ? [] : [nilType]),
          ]),
        ].join(" | ");
  const single = prop.nillable === true ? `${value} | ${prop.nilType ?? "null"}` : value;
  if (prop.tag === "anyAttribute") {
    return "Readonly<Record<string, string>>";
  }
  if (!prop.array) {
    return single;
  }
  return single.includes(" | ") ? `readonly (${single})[]` : `readonly ${single}[]`;
}

/**
 * The tags that map a property to XML. `namespaces` maps namespace URIs to prefixes;
 * `typeNamespace` is the namespace of the declaring type, which xml-docs gives
 * to its elements unless a property says otherwise.
 */
function mappingTags(
  prop: Prop,
  typeNamespace: string | undefined,
  namespaces: ReadonlyMap<string, string>,
): string[] {
  const namespaceTag = (namespace: string | undefined): string =>
    namespace === undefined
      ? "@xmlNamespace"
      : `@xmlNamespace ${namespace} ${namespaces.get(namespace) ?? ""}`;
  if (prop.tag === "element" && prop.members === undefined && prop.namespace !== typeNamespace) {
    return [...mappingTags(prop, prop.namespace, namespaces), namespaceTag(prop.namespace)];
  }
  // Union members take their own type's namespace; members without one take the field's.
  if (
    prop.members !== undefined &&
    typeNamespace !== undefined &&
    prop.members.some((member) => member.namespace === undefined)
  ) {
    return [namespaceTag(undefined)];
  }
  switch (prop.tag) {
    case "kind":
      // The literal names the element unless the tag does.
      return [
        prop.xmlName === undefined || JSON.stringify(prop.xmlName) === prop.type
          ? "@xmlKind"
          : `@xmlKind ${prop.xmlName}`,
      ];
    case "nil":
      return ["@xmlNil"];
    case "type":
      return [
        prop.namespace === undefined
          ? "@xmlType"
          : `@xmlType ${prop.namespace} ${namespaces.get(prop.namespace) ?? ""}`,
      ];
    case "attribute":
      return [
        prop.xmlName === prop.name ? "@xmlAttribute" : `@xmlAttribute ${prop.xmlName ?? ""}`,
        ...(prop.namespace === undefined ? [] : [namespaceTag(prop.namespace)]),
      ];
    case "text":
      return ["@xmlText"];
    case "element":
      return [
        ...(prop.members !== undefined || prop.xmlName === prop.name
          ? []
          : [`@xmlElement ${prop.xmlName ?? ""}`]),
        ...(prop.tokens === true ? ["@xmlTokens"] : []),
      ];
    case "any":
      return ["@xmlAny"];
    case "anyAttribute":
      return ["@xmlAnyAttribute"];
  }
}

/** The `@xml*` tags of a property. */
function propTags(
  prop: Prop,
  typeNamespace: string | undefined,
  namespaces: ReadonlyMap<string, string>,
): string[] {
  return [
    ...mappingTags(prop, typeNamespace, namespaces),
    ...(prop.simple === undefined ? [] : numberTags(prop.simple.info)),
    // Only a single value that has to be there can be missing.
    ...(prop.openGroup === true && !prop.optional && !prop.array ? ["@xmlOpenGroup"] : []),
    ...(prop.xmlDefault === undefined ? [] : [`@xmlDefault ${prop.xmlDefault}`]),
  ];
}

/**
 * Declarations in the given order, except that a class comes after the class
 * it extends: classes cannot be used before they are declared.
 */
function basesFirst(decls: readonly Decl[]): Decl[] {
  const byName = new Map(decls.map((decl) => [decl.name, decl]));
  const done = new Set<Decl>();
  const result: Decl[] = [];
  const visit = (decl: Decl): void => {
    if (done.has(decl)) {
      return;
    }
    done.add(decl);
    const base =
      decl.form === "object" && decl.extends !== undefined ? byName.get(decl.extends) : undefined;
    if (base !== undefined) {
      visit(base);
    }
    result.push(decl);
  };
  for (const decl of decls) {
    visit(decl);
  }
  return result;
}

function printAlias(state: GeneratorState, decl: AliasDecl): string {
  return [
    ...jsDoc("", decl.doc, [...(state.jsonSchema ? (decl.schema ?? []) : []), ...(decl.xsd ?? [])]),
    `export type ${decl.name} = ${decl.type};`,
  ].join("\n");
}

function printObject(state: GeneratorState, decl: ObjectDecl): string {
  const tags: string[] = [];
  if (decl.root !== undefined) {
    tags.push(`@xmlRoot ${decl.root}`);
  }
  if (decl.namespace !== undefined) {
    tags.push(`@xmlNamespace ${decl.namespace} ${state.prefixes.get(decl.namespace) ?? ""}`);
  }
  tags.push(...(decl.xsd ?? []));
  const props = decl.props.toSorted((a, b) => TAG_ORDER[a.tag] - TAG_ORDER[b.tag]);
  const modifiers = state.style === "class" ? "declare readonly" : "readonly";
  const lines = props.flatMap((prop) => [
    ...jsDoc("  ", prop.doc, [
      ...propTags(prop, decl.namespace, state.prefixes),
      ...(state.jsonSchema ? schemaTags(prop) : []),
      ...(prop.xsd ?? []),
    ]),
    `  ${modifiers} ${prop.name}${prop.optional ? "?" : ""}: ${typeExpression(prop)};`,
  ]);
  if (state.style === "class") {
    const constructor = [
      `  constructor(init: ${decl.name}) {`,
      decl.extends === undefined ? "    Object.assign(this, init);" : "    super(init);",
      "  }",
    ];
    const members = lines.length === 0 ? constructor : [...lines, "", ...constructor];
    const extendsClause = decl.extends === undefined ? "" : ` extends ${decl.extends}`;
    return [
      ...jsDoc("", decl.doc, tags),
      `export class ${decl.name}${extendsClause} {`,
      ...members,
      "}",
    ].join("\n");
  }
  const body = lines.length === 0 ? "{}" : `{\n${lines.join("\n")}\n}`;
  const head =
    state.style === "interface"
      ? `export interface ${decl.name}${decl.extends === undefined ? "" : ` extends ${decl.extends}`} ${body}`
      : `export type ${decl.name} = ${decl.extends === undefined ? "" : `${decl.extends} & `}${body};`;
  return [...jsDoc("", decl.doc, tags), head].join("\n");
}

export function print(state: GeneratorState): string {
  if (state.roundTrip && state.jsonSchema) {
    preferJsonTags(state);
  }
  const sorted = state.decls.toSorted((a, b) => a.order - b.order || a.seq - b.seq);
  const decls = state.style === "class" ? basesFirst(sorted) : sorted;
  const blocks = decls.map((decl) =>
    decl.form === "alias" ? printAlias(state, decl) : printObject(state, decl),
  );
  const header = ["// Generated by @xmlez/xsd-codegen. Do not edit.", ""];
  if (state.usesXmlNode) {
    header.push(`import type { XmlNode } from "@xmlez/adapter";`, "");
  }
  return `${[...header, blocks.join("\n\n")].join("\n")}\n`;
}

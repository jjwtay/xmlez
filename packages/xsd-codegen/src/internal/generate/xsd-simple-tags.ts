/** Round-trip `@xsd*` tags for simple types: restrictions, lists, unions and inline types. */

import {
  type Facet,
  type SchemaDocument,
  type SimpleType,
  XSD_NAMESPACE,
  formatAttributes,
  splitClarkName,
} from "@xmlez/xsd";
import { constraintTags, sameFacets, xsdFromJson } from "../json-schema.js";
import { type SimpleInfo, expressionOf, numberTags } from "../simple.js";
import { documentationOf, pascalCase } from "../text.js";
import type { AliasDecl, Context } from "./decl.js";
import { simpleInfoOfNode } from "./simple-info.js";
import type { GeneratorState } from "./state.js";

/**
 * Whether `generateXsd` writes a simple type's restriction back from its
 * JSON Schema tags alone: a built-in base, and facets they all say.
 */
export function restrictionFromJson(
  state: GeneratorState,
  node: SimpleType,
  info: SimpleInfo,
  document: SchemaDocument,
): boolean {
  const derivation = node.derivation;
  if (
    !state.jsonSchema ||
    derivation.kind !== "restriction" ||
    derivation.base === undefined ||
    info.list === true ||
    (info.literals?.length ?? 0) > 0
  ) {
    return false;
  }
  const key = state.set.resolveQName(derivation.base, document);
  const name = key === undefined ? undefined : splitClarkName(key);
  const written = xsdFromJson(info, constraintTags(info));
  return (
    name?.namespace === XSD_NAMESPACE &&
    written?.base === name.local &&
    sameFacets(written.facets, derivation.facets ?? [])
  );
}

/**
 * Whether the type's literals are all of the values that the facets list. A
 * type such as `number | "x"` does not say which numbers: a list of only its
 * strings would make those numbers invalid.
 */
function typeHasEnumeration(facets: readonly Facet[], info: SimpleInfo): boolean {
  const listed = facets.filter((facet) => facet.kind === "enumeration");
  return (
    listed.length > 0 &&
    listed.every((facet) => info.literals?.includes(String(facet.value)) === true)
  );
}

/** The tags of a simple type's derivation; inline simple types become anonymous aliases. */
function derivationXsd(
  state: GeneratorState,
  node: SimpleType,
  document: SchemaDocument,
  hint: string,
  info: SimpleInfo,
): string[] {
  const tags: string[] = [];
  if (node.final !== undefined) {
    tags.push(`@xsdAttributes ${formatAttributes([["final", node.final]])}`);
  }
  const derivation = node.derivation;
  switch (derivation.kind) {
    case "restriction":
      // JSON Schema tags say it: no @xsd* tags needed.
      // The alias of a decimal is a string, which does not say that it is one.
      if (
        !numberTags(info).includes("@xmlDecimal") &&
        restrictionFromJson(state, node, info, document)
      ) {
        break;
      }
      if (derivation.base !== undefined) {
        tags.push(`@xsdRestriction ${state.qnameOf(derivation.base, document)}`);
      } else if (derivation.simpleType !== undefined) {
        state.warn(document, `${hint}: a restriction of an inline simple type is not written back`);
      }
      if (typeHasEnumeration(derivation.facets ?? [], info)) {
        tags.push("@xsdEnumeration");
      }
      for (const facet of derivation.facets ?? []) {
        if (facet.kind !== "enumeration" && "value" in facet) {
          tags.push(`@xsdFacets ${formatAttributes([[facet.kind, String(facet.value)]])}`);
        }
      }
      break;
    case "list":
      if (derivation.itemType !== undefined) {
        tags.push(`@xsdList ${state.qnameOf(derivation.itemType, document)}`);
      } else if (derivation.simpleType !== undefined) {
        tags.push(
          `@xsdListItem ${anonymousSimpleType(state, derivation.simpleType, document, `${hint}Item`)}`,
        );
      }
      break;
    case "union": {
      const members = (derivation.memberTypes ?? "")
        .split(/\s+/)
        .filter(Boolean)
        .map((member) => state.qnameOf(member, document));
      const inline = (derivation.simpleTypes ?? []).map(
        (member) =>
          `@xsdUnionMember ${anonymousSimpleType(state, member, document, `${hint}Member`)}`,
      );
      tags.push(`@xsdUnion ${members.join(" ")}`.trimEnd(), ...inline);
      break;
    }
  }
  return tags;
}

/** An `@xsdAnonymous` alias standing for an inline simple type; returns its name. */
export function anonymousSimpleType(
  state: GeneratorState,
  node: SimpleType,
  document: SchemaDocument,
  hint: string,
): string {
  const existing = state.anonymousSimpleTypes.get(node);
  if (existing !== undefined) {
    return existing;
  }
  const name = state.reserve(hint, "Type");
  state.anonymousSimpleTypes.set(node, name);
  const context: Context = {
    document,
    label: `simpleType "${name}"`,
    owner: name,
    order: Number.MAX_SAFE_INTEGER,
  };
  const decl = state.addDecl<AliasDecl>({
    seq: state.decls.length,
    form: "alias",
    name,
    order: context.order,
    doc: documentationOf(node.annotation),
    type: "string",
  });
  const info = simpleInfoOfNode(state, node, context);
  decl.type = expressionOf(info);
  decl.schema = constraintTags(info);
  decl.xsd = ["@xsdAnonymous", ...derivationXsd(state, node, document, name, info)];
  state.anonymousAliases.set(name, { node, info, document, decl });
  return name;
}

export function simpleTypeXsd(
  state: GeneratorState,
  key: string,
  node: SimpleType,
  document: SchemaDocument,
  info: SimpleInfo,
): string[] {
  const local = splitClarkName(key).local;
  return [
    `@xsdSimpleType ${state.qname(key, document)}`,
    ...derivationXsd(state, node, document, `${pascalCase(local)}SimpleType`, info),
  ];
}

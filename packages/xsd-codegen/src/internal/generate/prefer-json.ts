/** Drops `@xsd*` tags that the JSON Schema tags already say exactly. */

import { type SimpleType, formatAttributes, parseAttributes } from "@xmlez/xsd";
import { valueFromJson, xsdFromJson } from "../json-schema.js";
import type { Prop } from "./decl.js";
import { restrictionFromJson } from "./xsd-simple-tags.js";
import { schemaTags } from "./schema-tags.js";
import type { GeneratorState } from "./state.js";

function hasFacets(node: SimpleType): boolean {
  return node.derivation.kind === "restriction" && (node.derivation.facets?.length ?? 0) > 0;
}

function preferJson(
  state: GeneratorState,
  prop: Prop,
  dropped: Set<string>,
): readonly string[] | undefined {
  const simple = prop.simple;
  if (
    prop.xsd === undefined ||
    prop.array ||
    simple === undefined ||
    (prop.tag !== "attribute" && prop.tag !== "element" && prop.tag !== "text")
  ) {
    return prop.xsd;
  }
  const json = schemaTags(prop);
  const { info } = simple;
  const plain = !simple.named && info.list !== true && (info.literals?.length ?? 0) === 0;
  const redundant = (key: string, value: string): boolean => {
    switch (key) {
      case "type": {
        // A built-in type the TypeScript type and JSON Schema tags give.
        const written = plain ? xsdFromJson(info.category, json) : undefined;
        return (
          written !== undefined && written.facets.length === 0 && value === `xs:${written.base}`
        );
      }
      case "simpleType": {
        // An inline restriction the property's JSON Schema tags write (text takes no facets).
        const anonymous = state.anonymousAliases.get(value);
        const replaced =
          prop.tag !== "text" &&
          anonymous !== undefined &&
          anonymous.decl.doc === undefined &&
          anonymous.node.final === undefined &&
          // Without facets, generateXsd writes the built-in type, not an inline one.
          hasFacets(anonymous.node) &&
          restrictionFromJson(state, anonymous.node, anonymous.info, anonymous.document);
        if (replaced) {
          dropped.add(value);
        }
        return replaced;
      }
      case "default":
        return valueFromJson(json, "default") === value;
      case "fixed":
        return valueFromJson(json, "const") === value;
      default:
        return false;
    }
  };
  const prefix = "@xsdAttributes ";
  return prop.xsd.flatMap((tag) => {
    const parsed = tag.startsWith(prefix) ? parseAttributes(tag.slice(prefix.length)) : tag;
    if (typeof parsed === "string") {
      return [tag];
    }
    const kept = [...parsed].filter(([key, value]) => !redundant(key, value));
    return kept.length === 0 ? [] : [`${prefix}${formatAttributes(kept)}`];
  });
}

/**
 * Leaves out what a property's `@xsdAttributes` say that its JSON Schema
 * tags say too, and the inline simple types no tag names any more.
 */
export function preferJsonTags(state: GeneratorState): void {
  const dropped = new Set<string>();
  for (const decl of state.decls) {
    if (decl.form === "object") {
      for (const prop of decl.props) {
        prop.xsd = preferJson(state, prop, dropped);
      }
    }
  }
  const texts = state.decls.flatMap((decl) => [
    ...(decl.xsd ?? []),
    ...(decl.form === "object" ? decl.props.flatMap((prop) => prop.xsd ?? []) : []),
  ]);
  for (const name of dropped) {
    const reference = new RegExp(`(^|[\\s=\\[])${name}(?![\\w$])`);
    const alias = state.anonymousAliases.get(name)?.decl;
    if (alias !== undefined && !texts.some((text) => reference.test(text))) {
      state.decls.splice(state.decls.indexOf(alias), 1);
    }
  }
}

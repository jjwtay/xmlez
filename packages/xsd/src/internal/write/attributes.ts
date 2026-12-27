/** Writes attribute declarations, attribute group references and attribute wildcards. */

import type { FieldModel, TypeModel } from "@xmlez/xml-docs";
import type { AnyAttribute, Attribute, AttributeDeclaration, AttributeGroup } from "../../model.js";
import { readJsonTags } from "../json-schema/tags.js";
import { tag, tags } from "./tags.js";
import { ATTRIBUTE_KEYS, PROHIBITED_KEYS } from "./keys.js";
import { groupKey } from "./names.js";
import type { DocumentBuilder } from "./builder.js";
import { optional } from "./optional.js";
import { annotationOf } from "./annotation.js";
import { scalarReference } from "./scalars.js";
import type { WriterState } from "./state.js";

function attributeDeclaration(
  state: WriterState,
  field: FieldModel & { kind: "attribute" },
  document: DocumentBuilder,
  context: string,
): Attribute {
  const where = `${context}, attribute ${field.property}`;
  const attributes = state.attributesOf(field.annotations, ATTRIBUTE_KEYS, where);
  const ref = attributes.get("ref");
  const annotation = annotationOf(field.doc);
  if (ref !== undefined || field.xmlName.startsWith("xml:")) {
    return {
      kind: "attribute",
      ref: ref === undefined ? field.xmlName : state.rewrite(ref, document, where),
      ...(field.optional ? {} : { use: "required" }),
    };
  }
  const qualified = field.namespace !== undefined;
  const formDefault = document.attributes.get("attributeFormDefault") ?? "unqualified";
  const form =
    attributes.get("form") ??
    (qualified === (formDefault === "qualified")
      ? undefined
      : qualified
        ? "qualified"
        : "unqualified");
  const type = scalarReference(state, field, document, where);
  const use = attributes.get("use") ?? (field.optional ? undefined : "required");
  const json = readJsonTags(field.annotations);
  return {
    kind: "attribute",
    name: field.xmlName,
    ...("type" in type ? { type: type.type } : {}),
    ...(use === "optional" || use === "required" || use === "prohibited" ? { use } : {}),
    ...optional("default", attributes.get("default") ?? json.default),
    ...optional("fixed", attributes.get("fixed") ?? json.const),
    ...optional("form", form === "qualified" || form === "unqualified" ? form : undefined),
    ...optional("annotation", annotation),
    ...("typeDefinition" in type && type.typeDefinition.kind === "simpleType"
      ? { simpleType: type.typeDefinition }
      : {}),
  };
}

/** The attributes of the base type that `@xsdProhibited` leaves out of a restriction. */
export function prohibitedAttributes(
  state: WriterState,
  type: TypeModel,
  document: DocumentBuilder,
  context: string,
): Attribute[] {
  const texts = tags(type.annotations, "xsdProhibited");
  if (texts.length > 0 && tag(type.annotations, "xsdRestriction") === undefined) {
    state.warn(`${context}: @xsdProhibited needs @xsdRestriction`);
    return [];
  }
  return texts.flatMap((text): Attribute[] => {
    const attributes = state.parse(text, PROHIBITED_KEYS, context);
    const ref = attributes.get("ref");
    const name = attributes.get("name");
    const form = attributes.get("form");
    if (ref === undefined && name === undefined) {
      state.warn(`${context}: @xsdProhibited needs a name or a ref`);
      return [];
    }
    return [
      {
        kind: "attribute",
        ...(ref === undefined
          ? optional("name", name)
          : { ref: state.rewrite(ref, document, context) }),
        use: "prohibited",
        ...optional("form", form === "qualified" || form === "unqualified" ? form : undefined),
      },
    ];
  });
}

export function attributeDeclarations(
  state: WriterState,
  fields: readonly FieldModel[],
  document: DocumentBuilder,
  context: string,
): AttributeDeclaration[] {
  const result: AttributeDeclaration[] = [];
  let group: { name: string; members: Attribute[] } | undefined;
  const flush = (): void => {
    if (group === undefined) {
      return;
    }
    const name = state.resolve(group.name, context);
    result.push({ kind: "attributeGroup", ref: state.write(name, document) });
    const key = groupKey(name);
    if (!state.attributeGroups.has(key)) {
      state.attributeGroups.add(key);
      const home = state.document(name.namespace);
      const definition: AttributeGroup = {
        kind: "attributeGroup",
        name: name.local,
        attributes: group.members,
      };
      home.content.push(definition);
    }
    group = undefined;
  };
  for (const field of fields) {
    if (field.kind !== "attribute") {
      continue;
    }
    const attribute = attributeDeclaration(state, field, document, context);
    const groupName = tag(field.annotations, "xsdAttributeGroup");
    if (groupName === undefined) {
      flush();
      result.push(attribute);
    } else {
      if (group !== undefined && group.name !== groupName) {
        flush();
      }
      group ??= { name: groupName, members: [] };
      group.members.push(attribute);
    }
  }
  flush();
  return result;
}

export function anyAttributeOf(
  state: WriterState,
  fields: readonly FieldModel[],
  context: string,
): AnyAttribute | undefined {
  // One that came from an attribute group belongs to the group.
  const field = fields.find(
    (candidate) =>
      candidate.kind === "anyAttribute" &&
      tag(candidate.annotations, "xsdAttributeGroup") === undefined,
  );
  if (field === undefined) {
    return undefined;
  }
  const attributes = state.parse(
    tags(field.annotations, "xsdAttributes").join(" "),
    new Set(["namespace", "processContents"]),
    `${context}, ${field.property}`,
  );
  const processContents = attributes.get("processContents");
  return {
    kind: "anyAttribute",
    ...optional("namespace", attributes.get("namespace")),
    ...(processContents === "skip" || processContents === "lax" || processContents === "strict"
      ? { processContents }
      : processContents === undefined
        ? { processContents: "lax" as const }
        : {}),
  };
}

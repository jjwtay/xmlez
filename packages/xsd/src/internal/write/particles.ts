/** Writes content models: sequences, choices, all groups, local elements and wildcards. */

import type {
  Annotation as TagAnnotation,
  FieldModel,
  TypeModel,
  ValueType,
  ChoiceMember,
} from "@xmlez/xml-docs";
import type {
  AllParticle,
  Element,
  NestedParticle,
  SimpleType,
  TypeDefParticle,
} from "../../model.js";
import { type ContentParticle, type Occurs, parseContent } from "../annotations.js";
import { readJsonTags } from "../json-schema/tags.js";
import { ELEMENT_KEYS } from "./keys.js";
import type { DocumentBuilder } from "./builder.js";
import { optional } from "./optional.js";
import { annotationOf } from "./annotation.js";
import { occursAttributes } from "./occurs.js";
import { inlineSimpleType } from "./simple-types.js";
import { type TypeReference, scalarTypeReference } from "./scalars.js";
import { isAnonymous, isElement } from "./classify.js";
import { typeNameOf } from "./type-names.js";
import type { WriterState } from "./state.js";

function valueReference(
  state: WriterState,
  value: ValueType,
  alias: string | undefined,
  document: DocumentBuilder,
  context: string,
  annotations: readonly TagAnnotation[] = [],
): TypeReference {
  if (value.kind !== "object") {
    return scalarTypeReference(state, value, alias, document, context, annotations);
  }
  const type = state.types.get(value.name);
  if (type !== undefined && isAnonymous(type)) {
    return { typeDefinition: state.complexTypeOf(type, document) };
  }
  const name = typeNameOf(state, value.name);
  return name === undefined ? {} : { type: state.write(name, document) };
}

/** A local element described entirely by its attributes in `@xsdContent`. */
function describedElement(
  state: WriterState,
  name: string,
  attributes: ReadonlyMap<string, string>,
  document: DocumentBuilder,
  context: string,
): Element {
  const where = `${context}, element ${name}`;
  for (const key of attributes.keys()) {
    if (!ELEMENT_KEYS.has(key) || key === "name") {
      state.warn(`${where}: unknown attribute "${key}"`);
    }
  }
  const type = attributes.get("type");
  const form = attributes.get("form");
  const nillable = attributes.get("nillable");
  const inlineOf = (alias: string | undefined): SimpleType | undefined =>
    alias === undefined ? undefined : inlineSimpleType(state, alias, document, where);
  return {
    kind: "element",
    name,
    ...optional(
      "type",
      type === undefined || type === "" ? undefined : state.rewrite(type, document, where),
    ),
    ...optional("default", attributes.get("default")),
    ...optional("fixed", attributes.get("fixed")),
    ...optional("nillable", nillable === undefined ? undefined : nillable === "true"),
    ...optional("block", attributes.get("block")),
    ...(form === "qualified" || form === "unqualified" ? { form } : {}),
    ...optional("annotation", annotationOf(attributes.get("doc"))),
    ...optional("typeDefinition", inlineOf(attributes.get("simpleType"))),
  };
}

/**
 * A union's members with one for each element: that of its declared type, which
 * is read without `xsi:type`. An element with a nil member is nillable.
 */
function elementsOf(
  members: readonly ChoiceMember[],
): readonly { readonly member: ChoiceMember; readonly nillable: boolean }[] {
  return [...new Set(members.map((member) => member.kind))].flatMap((kind) => {
    const same = members.filter((member) => member.kind === kind);
    const member =
      same.find(({ xsiType }) => xsiType?.optional === true) ??
      same.find(({ nil }) => nil === undefined);
    return member === undefined
      ? []
      : [{ member, nillable: same.some(({ nil }) => nil !== undefined) }];
  });
}

function localElement(
  state: WriterState,
  field: FieldModel & { kind: "element" | "typed" },
  document: DocumentBuilder,
  context: string,
): Element {
  const where = `${context}, element ${field.property}`;
  const attributes = state.attributesOf(field.annotations, ELEMENT_KEYS, where);
  const formDefault = document.attributes.get("elementFormDefault") ?? "unqualified";
  const qualified = field.namespace !== undefined;
  const defaultForm = attributes.get("form");
  const form =
    defaultForm ??
    (qualified === (formDefault === "qualified")
      ? undefined
      : qualified
        ? "qualified"
        : "unqualified");
  const declaredType = attributes.get("type");
  const inline = attributes.get("simpleType");
  let type: TypeReference;
  if (inline !== undefined) {
    const simpleType = inlineSimpleType(state, inline, document, where);
    type = simpleType === undefined ? {} : { typeDefinition: simpleType };
  } else if (declaredType !== undefined) {
    type = declaredType === "" ? {} : { type: state.rewrite(declaredType, document, where) };
  } else if (field.kind === "typed") {
    const member =
      field.members.find((candidate) => candidate.typeName === field.fallback) ?? field.members[0];
    type =
      member === undefined
        ? {}
        : valueReference(
            state,
            { kind: "object", name: member.typeName },
            undefined,
            document,
            where,
          );
  } else {
    // The tags of a repeated element describe the array, not each value.
    const annotations = field.repeated ? [] : field.annotations;
    type = valueReference(state, field.type, field.alias, document, where, annotations);
  }
  const json = field.repeated
    ? { default: undefined, const: undefined }
    : readJsonTags(field.annotations);
  return {
    kind: "element",
    name: field.xmlName,
    ...("type" in type ? { type: type.type } : {}),
    ...optional("default", attributes.get("default") ?? json.default),
    ...optional("fixed", attributes.get("fixed") ?? json.const),
    // A type that allows null or has a nil member is nillable, unless the tag says otherwise.
    ...optional(
      "nillable",
      attributes.has("nillable")
        ? attributes.get("nillable") === "true"
        : field.nillable || field.nil !== undefined
          ? true
          : undefined,
    ),
    ...optional("block", attributes.get("block")),
    ...optional("form", form === "qualified" || form === "unqualified" ? form : undefined),
    ...optional("annotation", annotationOf(field.doc)),
    ...("typeDefinition" in type ? { typeDefinition: type.typeDefinition } : {}),
  };
}

function contentParticle(
  state: WriterState,
  particle: ContentParticle,
  type: TypeModel,
  document: DocumentBuilder,
  context: string,
): NestedParticle {
  switch (particle.kind) {
    case "sequence":
    case "choice":
      return {
        kind: particle.kind,
        ...occursAttributes(particle.occurs),
        ...optional("annotation", annotationOf(particle.doc)),
        particles: particle.particles.map((child) =>
          contentParticle(state, child, type, document, context),
        ),
      };
    case "all":
      // Only a type's whole content can be an all group.
      state.warn(`${context}: @xsdContent: an all group must be the whole content`);
      return {
        kind: "sequence",
        ...occursAttributes(particle.occurs),
        particles: particle.particles.map((child) =>
          contentParticle(state, child, type, document, context),
        ),
      };
    case "ref":
      return {
        kind: "element",
        ref: state.rewrite(particle.name, document, context),
        ...occursAttributes(particle.occurs),
      };
    case "element": {
      if (particle.attributes.size > 0) {
        return {
          ...describedElement(state, particle.property, particle.attributes, document, context),
          ...occursAttributes(particle.occurs),
        };
      }
      const field = type.fields.find((candidate) => candidate.property === particle.property);
      if (field === undefined || (field.kind !== "element" && field.kind !== "typed")) {
        state.warn(
          `${context}: @xsdContent names "${particle.property}", which is not an element property`,
        );
        return { kind: "element", name: particle.property, ...occursAttributes(particle.occurs) };
      }
      return {
        ...localElement(state, field, document, context),
        ...occursAttributes(particle.occurs),
      };
    }
    case "any": {
      const processContents = particle.attributes.get("processContents");
      return {
        kind: "any",
        ...optional("namespace", particle.attributes.get("namespace")),
        ...(processContents === "skip" || processContents === "lax" || processContents === "strict"
          ? { processContents }
          : {}),
        ...occursAttributes(particle.occurs),
      };
    }
  }
}

/** The particles a field reads, when there is no `@xsdContent`. */
function fieldParticles(
  state: WriterState,
  field: FieldModel,
  document: DocumentBuilder,
  context: string,
): NestedParticle[] {
  // `@minItems` and `@maxItems` count a repeated element's occurrences.
  const json = readJsonTags(field.annotations);
  const repeated = "repeated" in field && field.repeated;
  const occurs: Occurs = {
    min: field.optional ? 0 : repeated ? (json.minItems ?? 1) : 1,
    max: repeated ? json.maxItems : 1,
  };
  switch (field.kind) {
    case "element":
    case "typed":
      return [{ ...localElement(state, field, document, context), ...occursAttributes(occurs) }];
    case "list": {
      const item: Element = {
        kind: "element",
        name: field.itemName,
        ...valueReference(state, field.type, undefined, document, context),
        minOccurs: json.minItems ?? 0,
        maxOccurs: json.maxItems ?? "unbounded",
      };
      return [
        {
          kind: "element",
          name: field.xmlName,
          ...(field.optional ? { minOccurs: 0 } : {}),
          typeDefinition: {
            kind: "complexType",
            particle: { kind: "sequence", particles: [item] },
          },
        },
      ];
    }
    case "choice": {
      const members = elementsOf(field.members).map(({ member, nillable }): Element => {
        const memberType = state.types.get(member.typeName);
        if (memberType !== undefined && isElement(state, memberType)) {
          const namespace = memberType.namespace?.uri ?? state.mainNamespace;
          return {
            kind: "element",
            ref: state.write({ namespace, local: member.xmlName }, document),
          };
        }
        return {
          kind: "element",
          name: member.xmlName,
          ...(nillable ? { nillable } : {}),
          ...valueReference(
            state,
            { kind: "object", name: member.typeName },
            undefined,
            document,
            context,
          ),
        };
      });
      return [
        {
          kind: "choice",
          ...occursAttributes({
            min: field.optional ? 0 : field.repeated ? (json.minItems ?? 1) : 1,
            max: field.text ? undefined : field.repeated ? json.maxItems : 1,
          }),
          particles: members,
        },
      ];
    }
    case "any":
      return [{ kind: "any", processContents: "lax", minOccurs: 0, maxOccurs: "unbounded" }];
    default:
      return [];
  }
}

export function particleOf(
  state: WriterState,
  type: TypeModel,
  own: readonly FieldModel[],
  document: DocumentBuilder,
  content: string | undefined,
  context: string,
): TypeDefParticle | undefined {
  if (content !== undefined) {
    const parsed = parseContent(content);
    if (typeof parsed === "string") {
      state.warn(`${context}: @xsdContent: ${parsed}`);
      return undefined;
    }
    if (parsed.kind === "all") {
      return {
        kind: "all",
        ...occursAttributes(parsed.occurs),
        ...optional("annotation", annotationOf(parsed.doc)),
        particles: parsed.particles.flatMap((child): AllParticle[] => {
          const written = contentParticle(state, child, type, document, context);
          if (written.kind === "sequence" || written.kind === "choice") {
            state.warn(`${context}: @xsdContent: an all group holds only elements and any`);
            return [];
          }
          return [written];
        }),
      };
    }
    const particle = contentParticle(state, parsed, type, document, context);
    return particle.kind === "element" || particle.kind === "any"
      ? { kind: "sequence", particles: [particle] }
      : particle;
  }
  const particles = own.flatMap((field) => fieldParticles(state, field, document, context));
  return particles.length === 0 ? undefined : { kind: "sequence", particles };
}

/** Round-trip `@xsd*` tags for complex types and their content models. */

import {
  type AllParticle,
  type AttributeDeclaration,
  type ComplexType,
  type ContentParticle,
  type Facet,
  type GroupParticle,
  type NestedParticle,
  type TypeDefParticle,
  formatAttributes,
  formatContent,
} from "@xmlez/xsd";
import { documentationOf } from "../text.js";
import type { Context, Prop } from "./decl.js";
import { elementEntries } from "./xsd-element-tags.js";
import { anonymousSimpleType } from "./xsd-simple-tags.js";
import type { GeneratorState } from "./state.js";

/** A content model in the `@xsdContent` grammar; local elements name their properties. */
function contentOf(
  state: GeneratorState,
  particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
  context: Context,
  props: readonly Prop[],
  groups: ReadonlySet<string>,
): ContentParticle {
  const occurs = {
    min: particle.minOccurs ?? 1,
    max: particle.maxOccurs === "unbounded" ? undefined : (particle.maxOccurs ?? 1),
  };
  switch (particle.kind) {
    case "sequence":
    case "choice":
    case "all":
      return {
        kind: particle.kind,
        occurs,
        doc: documentationOf(particle.annotation),
        particles: particle.particles.map((child) =>
          contentOf(state, child, context, props, groups),
        ),
      };
    case "element": {
      if (particle.ref !== undefined) {
        return { kind: "ref", name: state.qnameOf(particle.ref, context.document), occurs };
      }
      const form = particle.form ?? context.document.schema.elementFormDefault;
      const namespace = form === "qualified" ? context.document.targetNamespace : undefined;
      const prop = props.find(
        (candidate) =>
          candidate.tag === "element" &&
          candidate.members === undefined &&
          candidate.xmlName === particle.name &&
          candidate.namespace === namespace,
      );
      if (prop !== undefined) {
        return { kind: "element", property: prop.name, attributes: new Map(), occurs };
      }
      // An element inside an ordered union (mixed content, repeated
      // choices) has no property: the content model describes it.
      if (particle.typeDefinition?.kind === "complexType") {
        state.warn(
          context,
          `element "${particle.name ?? ""}" has an anonymous type and no property of its own; its type cannot be written back`,
        );
      }
      const doc = documentationOf(particle.annotation);
      return {
        kind: "element",
        property: particle.name ?? "",
        attributes: new Map([
          ...elementEntries(state, particle, context.document, false, context.owner),
          ...(particle.form === undefined ? [] : [["form", particle.form] as const]),
          ...(doc === undefined ? [] : [["doc", doc] as const]),
        ]),
        occurs,
      };
    }
    case "group": {
      // Groups are written inline: their content, with the reference's occurrences.
      const key =
        particle.ref === undefined
          ? undefined
          : state.set.resolveQName(particle.ref, context.document);
      const group = key === undefined ? undefined : state.set.groups.get(key);
      const inner =
        key === undefined || group?.node.particle === undefined || groups.has(key)
          ? []
          : [
              contentOf(
                state,
                group.node.particle,
                { ...context, document: group.document },
                props,
                new Set([...groups, key]),
              ),
            ];
      return { kind: "sequence", occurs, doc: undefined, particles: inner };
    }
    case "any":
      return {
        kind: "any",
        attributes: new Map([
          ...(particle.namespace === undefined ? [] : [["namespace", particle.namespace] as const]),
          ["processContents", particle.processContents ?? "strict"],
        ]),
        occurs,
      };
  }
}

/** The facets of simple content, whose text has the type of the base: also its enumeration. */
function facetTags(facets: readonly Facet[]): string[] {
  return facets.flatMap((facet) =>
    "value" in facet ? [`@xsdFacets ${formatAttributes([[facet.kind, String(facet.value)]])}`] : [],
  );
}

/** The attributes of the base that a restriction leaves out, which are no properties. */
function prohibitedTags(
  state: GeneratorState,
  declarations: readonly AttributeDeclaration[],
  context: Context,
): string[] {
  return declarations.flatMap((declaration) => {
    if (declaration.kind !== "attribute" || declaration.use !== "prohibited") {
      return [];
    }
    const entries: [string, string][] =
      declaration.ref === undefined
        ? [["name", declaration.name ?? ""]]
        : [["ref", state.qnameOf(declaration.ref, context.document)]];
    if (declaration.form !== undefined) {
      entries.push(["form", declaration.form]);
    }
    return [`@xsdProhibited ${formatAttributes(entries)}`];
  });
}

/** The tags of a complex type: its attributes, derivation by restriction and content model. */
export function complexXsd(
  state: GeneratorState,
  node: ComplexType,
  context: Context,
  props: readonly Prop[],
): string[] {
  const content = node.content;
  const entries: [string, string][] = [];
  if (node.abstract !== undefined) {
    entries.push(["abstract", String(node.abstract)]);
  }
  for (const key of ["final", "block"] as const) {
    const value = node[key];
    if (value !== undefined) {
      entries.push([key, value]);
    }
  }
  const mixed = node.mixed ?? (content?.kind === "complexContent" ? content.mixed : undefined);
  if (mixed !== undefined) {
    entries.push(["mixed", String(mixed)]);
  }
  const restriction = content?.derivation.kind === "restriction" ? content.derivation : undefined;
  if (restriction !== undefined && "simpleType" in restriction && restriction.simpleType) {
    entries.push([
      "simpleType",
      anonymousSimpleType(
        state,
        restriction.simpleType,
        context.document,
        `${context.owner}SimpleType`,
      ),
    ]);
  }
  const tags = entries.length === 0 ? [] : [`@xsdAttributes ${formatAttributes(entries)}`];
  if (restriction !== undefined) {
    tags.push(
      `@xsdRestriction ${state.qnameOf(restriction.base, context.document)}`,
      ...("facets" in restriction ? facetTags(restriction.facets ?? []) : []),
      ...prohibitedTags(state, restriction.attributes ?? [], context),
    );
  }
  const particle =
    content === undefined
      ? node.particle
      : content.kind === "complexContent"
        ? content.derivation.particle
        : undefined;
  if (particle !== undefined) {
    tags.push(
      `@xsdContent ${formatContent(contentOf(state, particle, context, props, new Set()))}`,
    );
  }
  return tags;
}

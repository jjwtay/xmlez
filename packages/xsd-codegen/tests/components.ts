import type { XmlNode } from "@xmlez/adapter";
import type {
  Annotation,
  AttributeDeclaration,
  AttributeGroup,
  ComplexType,
  Element,
  Facet,
  NestedParticle,
  SchemaDocument,
  SchemaSet,
  SimpleType,
  AllParticle,
  TypeDefParticle,
  AnyAttribute,
} from "@xmlez/xsd";

/**
 * Every component of a schema set in a canonical form, for comparing two
 * sets: QNames become Clark names, documentation is whitespace-normalized, and
 * defaults (occurrences, `use`, `form`) are made explicit. Document order and
 * prefixes do not matter.
 */
export function components(set: SchemaSet): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const document of set.documents) {
    const { schema } = document;
    result[`document ${document.targetNamespace ?? ""}`] = {
      elementFormDefault: schema.elementFormDefault ?? "unqualified",
      attributeFormDefault: schema.attributeFormDefault ?? "unqualified",
      version: schema.version,
      finalDefault: schema.finalDefault,
      blockDefault: schema.blockDefault,
      imports: schema.content.flatMap((item) =>
        item.kind === "import"
          ? [{ namespace: item.namespace, location: item.schemaLocation }]
          : [],
      ),
      // The schema's annotations are compared as one: its holder has one comment.
      annotation: annotation({
        kind: "annotation",
        items: schema.content.flatMap((item) => (item.kind === "annotation" ? item.items : [])),
      }),
    };
  }
  const canon = new Canonical(set);
  for (const [key, { node, document }] of set.elements) {
    result[`element ${key}`] = canon.element(node, document, true);
  }
  for (const [key, { node, document }] of set.types) {
    result[`type ${key}`] =
      node.kind === "simpleType"
        ? canon.simpleType(node, document)
        : canon.complexType(node, document);
  }
  for (const [key, { node, document }] of set.attributeGroups) {
    result[`attributeGroup ${key}`] = canon.attributeGroup(node, document);
  }
  for (const [key, { node, document }] of set.groups) {
    result[`group ${key}`] =
      node.particle === undefined ? undefined : canon.particle(node.particle, document);
  }
  for (const [key, { node, document }] of set.attributes) {
    result[`attribute ${key}`] = canon.attributes([node], document);
  }
  return result;
}

/** All text inside the nodes, nested elements (such as XHTML) included. */
function textOf(nodes: readonly XmlNode[] | undefined): string {
  return (nodes ?? [])
    .map((node) => {
      if ("#text" in node) {
        return String(node["#text"]);
      }
      const children = Object.entries(node).find(([key]) => key !== ":@")?.[1];
      return Array.isArray(children) ? textOf(children) : "";
    })
    .join("");
}

function text(nodes: readonly XmlNode[] | undefined): string {
  return textOf(nodes).replace(/\s+/g, " ").trim();
}

/**
 * An annotation's appinfo and its documentation. The `<documentation>`
 * elements of one annotation are compared as one text: TypeScript has one
 * comment for them.
 */
function annotation(node: Annotation | undefined): unknown {
  if (node === undefined) {
    return undefined;
  }
  const docs = node.items.filter((item) => item.kind === "documentation");
  const documentation = docs
    .map((item) => text(item.content))
    .filter((doc) => doc !== "")
    .join(" ");
  return [
    ...node.items
      .filter((item) => item.kind === "appinfo")
      .map((item) => ({ appinfo: text(item.content) })),
    ...(documentation === "" ? [] : [{ documentation }]),
  ];
}

class Canonical {
  constructor(private readonly set: SchemaSet) {}

  private name(qname: string | undefined, document: SchemaDocument): string | undefined {
    return qname === undefined
      ? undefined
      : (this.set.resolveQName(qname, document) ?? `?${qname}`);
  }

  element(node: Element, document: SchemaDocument, global: boolean): unknown {
    const form = node.form ?? document.schema.elementFormDefault ?? "unqualified";
    return {
      ...(node.ref === undefined
        ? {
            name: node.name,
            ...(global ? {} : { qualified: form === "qualified" }),
            type: this.name(node.type, document),
            substitutionGroup: node.substitutionGroup
              ?.split(/\s+/)
              .map((qname) => this.name(qname, document)),
            default: node.default,
            fixed: node.fixed,
            nillable: node.nillable ?? false,
            abstract: node.abstract ?? false,
            final: node.final,
            block: node.block,
            doc: annotation(node.annotation),
            typeDefinition:
              node.typeDefinition === undefined
                ? undefined
                : node.typeDefinition.kind === "simpleType"
                  ? this.simpleType(node.typeDefinition, document)
                  : this.complexType(node.typeDefinition, document),
          }
        : { ref: this.name(node.ref, document) }),
      ...(global ? {} : { min: node.minOccurs ?? 1, max: node.maxOccurs ?? 1 }),
    };
  }

  particle(
    node: TypeDefParticle | NestedParticle | AllParticle,
    document: SchemaDocument,
  ): unknown {
    switch (node.kind) {
      case "sequence":
      case "choice":
      case "all":
        return {
          kind: node.kind,
          min: node.minOccurs ?? 1,
          max: node.maxOccurs ?? 1,
          doc: annotation(node.annotation),
          particles: node.particles.map((child) => this.particle(child, document)),
        };
      case "element":
        return this.element(node, document, false);
      case "group":
        return {
          group: this.name(node.ref, document),
          min: node.minOccurs ?? 1,
          max: node.maxOccurs ?? 1,
        };
      case "any":
        return {
          any: node.namespace ?? "##any",
          processContents: node.processContents ?? "strict",
          min: node.minOccurs ?? 1,
          max: node.maxOccurs ?? 1,
        };
    }
  }

  attributes(
    nodes: readonly AttributeDeclaration[] | undefined,
    document: SchemaDocument,
  ): unknown {
    return (nodes ?? []).map((node) => {
      if (node.kind === "attributeGroup") {
        return { attributeGroup: this.name(node.ref, document) };
      }
      if (node.ref !== undefined) {
        return { ref: this.name(node.ref, document), use: node.use ?? "optional" };
      }
      const form = node.form ?? document.schema.attributeFormDefault ?? "unqualified";
      return {
        name: node.name,
        qualified: form === "qualified",
        type: this.name(node.type, document),
        use: node.use ?? "optional",
        default: node.default,
        fixed: node.fixed,
        doc: annotation(node.annotation),
        simpleType:
          node.simpleType === undefined ? undefined : this.simpleType(node.simpleType, document),
      };
    });
  }

  private anyAttribute(node: AnyAttribute | undefined): unknown {
    return node === undefined
      ? undefined
      : { namespace: node.namespace ?? "##any", processContents: node.processContents ?? "strict" };
  }

  attributeGroup(node: AttributeGroup, document: SchemaDocument): unknown {
    return {
      attributes: this.attributes(node.attributes, document),
      anyAttribute: this.anyAttribute(node.anyAttribute),
    };
  }

  complexType(node: ComplexType, document: SchemaDocument): unknown {
    const content = node.content;
    const derivation = content?.derivation;
    return {
      abstract: node.abstract ?? false,
      final: node.final,
      block: node.block,
      mixed:
        node.mixed ?? (content?.kind === "complexContent" ? content.mixed : undefined) ?? false,
      doc: annotation(node.annotation),
      content: content?.kind ?? "complexContent",
      derivation:
        derivation === undefined
          ? undefined
          : { kind: derivation.kind, base: this.name(derivation.base, document) },
      particle: (() => {
        const particle =
          derivation === undefined
            ? node.particle
            : "particle" in derivation
              ? derivation.particle
              : undefined;
        return particle === undefined ? undefined : this.particle(particle, document);
      })(),
      attributes: this.attributes(derivation?.attributes ?? node.attributes, document),
      anyAttribute: this.anyAttribute(derivation?.anyAttribute ?? node.anyAttribute),
      facets:
        derivation?.kind === "restriction" && "facets" in derivation
          ? facets(derivation.facets)
          : undefined,
    };
  }

  simpleType(node: SimpleType, document: SchemaDocument): unknown {
    const derivation = node.derivation;
    const common = { final: node.final, doc: annotation(node.annotation) };
    switch (derivation.kind) {
      case "restriction":
        return {
          ...common,
          restriction: this.name(derivation.base, document),
          simpleType:
            derivation.simpleType === undefined
              ? undefined
              : this.simpleType(derivation.simpleType, document),
          facets: facets(derivation.facets),
        };
      case "list":
        return {
          ...common,
          list: this.name(derivation.itemType, document),
          simpleType:
            derivation.simpleType === undefined
              ? undefined
              : this.simpleType(derivation.simpleType, document),
        };
      case "union":
        return {
          ...common,
          union: (derivation.memberTypes ?? "")
            .split(/\s+/)
            .filter((member) => member !== "")
            .map((member) => this.name(member, document)),
          simpleTypes: (derivation.simpleTypes ?? []).map((member) =>
            this.simpleType(member, document),
          ),
        };
    }
  }
}

/** Facets in a fixed order: their order has no meaning. */
function facets(nodes: readonly Facet[] | undefined): unknown {
  return (nodes ?? [])
    .map((facet) => `${facet.kind}=${"value" in facet ? String(facet.value) : ""}`)
    .toSorted();
}

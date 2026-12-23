/** Gives what `xs:redefine` replaces a name of its own, so that a redefinition can refer to it. */

import {
  type AttributeGroup,
  type ComplexType,
  type Group,
  type SchemaComponent,
  type SchemaDocument,
  type SchemaSet,
  type SimpleType,
  XSD_NAMESPACE,
  clarkName,
  splitClarkName,
} from "@xmlez/xsd";

/** A schema set in which every original is an ordinary component. */
export interface SeparatedSet {
  readonly set: SchemaSet;
  /** The nodes that were changed, with the ones of the schema that they come from. */
  readonly sources: ReadonlyMap<object, object>;
  /** The keys of the original types. */
  readonly originals: ReadonlySet<string>;
}

/** What a reference to the component's own name becomes; `undefined` leaves it out. */
type Refer = (qname: string) => string | undefined;

/** A type with another base. Without one, it has only its own content, or is a `text`. */
function typeWithBase(
  node: SimpleType | ComplexType,
  refer: Refer,
  text: string,
): SimpleType | ComplexType {
  if (node.kind === "simpleType") {
    const { derivation } = node;
    return derivation.kind === "restriction" && derivation.base !== undefined
      ? { ...node, derivation: { ...derivation, base: refer(derivation.base) ?? text } }
      : node;
  }
  const { content } = node;
  if (content === undefined) {
    return node;
  }
  const base = refer(content.derivation.base);
  if (content.kind === "simpleContent") {
    return {
      ...node,
      content: { ...content, derivation: { ...content.derivation, base: base ?? text } },
    };
  }
  if (base !== undefined) {
    return { ...node, content: { ...content, derivation: { ...content.derivation, base } } };
  }
  const { kind: _kind, id: _id, base: _base, annotation: _annotation, ...own } = content.derivation;
  const { content: _content, ...type } = node;
  const mixed = node.mixed ?? content.mixed;
  return { ...type, ...(mixed === undefined ? {} : { mixed }), ...own };
}

/** A particle with other references to the group that it is in; those that `refer` leaves out are gone. */
function particleWithRefs<T extends { readonly kind: string }>(particle: T, refer: Refer): T {
  if (particle.kind === "group" && "ref" in particle && typeof particle.ref === "string") {
    return { ...particle, ref: refer(particle.ref) ?? particle.ref };
  }
  if ("particles" in particle && Array.isArray(particle.particles)) {
    return {
      ...particle,
      particles: particle.particles.flatMap((inner: { readonly kind: string; ref?: string }) =>
        inner.kind === "group" && inner.ref !== undefined && refer(inner.ref) === undefined
          ? []
          : [particleWithRefs(inner, refer)],
      ),
    };
  }
  return particle;
}

function groupWithRefs(node: Group, refer: Refer): Group {
  return node.particle === undefined
    ? node
    : { ...node, particle: particleWithRefs(node.particle, refer) };
}

function attributeGroupWithRefs(node: AttributeGroup, refer: Refer): AttributeGroup {
  const attributes = node.attributes?.flatMap((item) => {
    if (item.kind !== "attributeGroup" || item.ref === undefined) {
      return [item];
    }
    const ref = refer(item.ref);
    return ref === undefined ? [] : [{ ...item, ref }];
  });
  return attributes === undefined ? node : { ...node, attributes };
}

/** Separates the originals of `xs:redefine` from what replaces them. */
export function separateOriginals(set: SchemaSet): SeparatedSet {
  const sources = new Map<object, object>();
  const originals = new Set<string>();
  const redefinitions = new Set<object>(
    set.documents.flatMap((document) =>
      document.schema.content.flatMap((item) => (item.kind === "redefine" ? item.content : [])),
    ),
  );
  if (redefinitions.size === 0) {
    return { set, sources, originals };
  }

  const separate = <T extends object>(
    components: ReadonlyMap<string, SchemaComponent<T>>,
    withRefs: (node: T, refer: Refer, document: SchemaDocument) => T,
    asOriginal: (node: T) => T,
  ): Map<string, SchemaComponent<T>> => {
    const result = new Map(components);
    const add = (component: SchemaComponent<T>, key: string, isOriginal: boolean): void => {
      const { document, node, redefines } = component;
      let next: string | undefined;
      if (redefines !== undefined) {
        const { namespace, local } = splitClarkName(component.key);
        for (let n = 1; next === undefined || result.has(next); n++) {
          next = clarkName(namespace, `${local}Original${n === 1 ? "" : String(n)}`);
        }
        // Takes the name, before the original of the original looks for one.
        result.set(next, redefines);
        add(redefines, next, true);
      }
      const name = next === undefined ? undefined : splitClarkName(next).local;
      const refer: Refer = (qname) =>
        set.resolveQName(qname, document) !== component.key
          ? qname
          : name === undefined
            ? undefined
            : `${qname.slice(0, qname.indexOf(":") + 1)}${name}`;
      const changed = redefinitions.has(node) ? withRefs(node, refer, document) : node;
      const written = isOriginal ? asOriginal(changed) : changed;
      sources.set(written, node);
      result.set(key, { key, node: written, document });
    };
    for (const [key, component] of components) {
      if (redefinitions.has(component.node)) {
        add(component, key, false);
      }
    }
    return result;
  };

  const types = separate<SimpleType | ComplexType>(
    set.types,
    (node, refer, document) => {
      const prefix = Object.entries(document.namespaces).find(([, uri]) => uri === XSD_NAMESPACE);
      return typeWithBase(node, refer, prefix?.[0] ? `${prefix[0]}:string` : "string");
    },
    // No `xsi:type` can name it.
    (node) => (node.kind === "complexType" ? { ...node, abstract: true } : node),
  );
  for (const key of types.keys()) {
    if (!set.types.has(key)) {
      originals.add(key);
    }
  }
  return {
    set: {
      ...set,
      types,
      groups: separate<Group>(set.groups, groupWithRefs, (node) => node),
      attributeGroups: separate<AttributeGroup>(
        set.attributeGroups,
        attributeGroupWithRefs,
        (node) => node,
      ),
    },
    sources,
    originals,
  };
}

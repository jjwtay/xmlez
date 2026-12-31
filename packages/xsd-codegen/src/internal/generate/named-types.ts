/** Finds the type that an option names: by its own name, or by that of an element with a type of its own. */

import type { ComplexType, SchemaDocument, SchemaSet } from "@xmlez/xsd";

export interface NamedType {
  readonly name: string;
  readonly node: ComplexType;
  readonly document: SchemaDocument;
}

/**
 * The complex type with a name, or `undefined` for a simple type. Throws for a
 * name that no type has, with the name of the option.
 */
export function typeNamed(set: SchemaSet, name: string, option: string): NamedType | undefined {
  const type = set.types.get(name);
  if (type !== undefined) {
    return type.node.kind === "simpleType"
      ? undefined
      : { name, node: type.node, document: type.document };
  }
  const element = set.elements.get(name);
  if (element === undefined) {
    throw new Error(`${option}: the schema has no type "${name}"`);
  }
  const { node, document } = element;
  if (node.typeDefinition?.kind === "complexType") {
    return { name, node: node.typeDefinition, document };
  }
  const key = node.type === undefined ? undefined : set.resolveQName(node.type, document);
  throw new Error(
    `${option}: element "${name}" has no type of its own${key === undefined ? "" : `; name its type "${key}"`}`,
  );
}

/** What `xs:redefine` made a type from, if it did: a type that has another name in the set. */
export function originalOf(
  set: SchemaSet,
  { node, document }: Pick<NamedType, "node" | "document">,
  originals: ReadonlySet<string>,
): NamedType | undefined {
  const base = node.content?.derivation.base;
  const name = base === undefined ? undefined : set.resolveQName(base, document);
  const original = name !== undefined && originals.has(name) ? set.types.get(name) : undefined;
  return name !== undefined && original?.node.kind === "complexType"
    ? { name, node: original.node, document: original.document }
    : undefined;
}

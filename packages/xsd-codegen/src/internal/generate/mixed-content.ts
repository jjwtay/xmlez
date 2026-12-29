/** Which types have mixed content that is read as one list of text and elements. */

import {
  type ComplexType,
  type GroupParticle,
  type SchemaDocument,
  type TypeDefParticle,
  XSD_NAMESPACE,
} from "@xmlez/xsd";
import type { GeneratorState } from "./state.js";

/** Whether the schema lets a type have text between its elements. */
export function isMixed({ mixed, content }: ComplexType): boolean {
  return mixed === true || (content?.kind === "complexContent" && content.mixed === true);
}

/** The particle that a type has itself. */
export function particleOf({
  content,
  particle,
}: ComplexType): TypeDefParticle | GroupParticle | undefined {
  if (content === undefined) {
    return particle;
  }
  return content.kind === "simpleContent" ? undefined : content.derivation.particle;
}

/** Whether a type extends one that can have properties. */
export function extendsType(
  state: GeneratorState,
  { content }: ComplexType,
  document: SchemaDocument,
): boolean {
  return (
    content?.kind === "complexContent" &&
    content.derivation.kind === "extension" &&
    state.set.resolveQName(content.derivation.base, document) !== `{${XSD_NAMESPACE}}anyType`
  );
}

/**
 * Whether the content becomes one ordered list of text and elements. That of a
 * type that extends another does not: it could not merge with the properties
 * of that type.
 */
export function hasMixedContent(
  state: GeneratorState,
  node: ComplexType,
  document: SchemaDocument,
): boolean {
  return isMixed(node) && particleOf(node) !== undefined && !extendsType(state, node, document);
}

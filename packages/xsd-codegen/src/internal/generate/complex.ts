/** The base and properties of a complex type, and of an element's content. */

import {
  type ComplexType,
  type Element,
  type SchemaDocument,
  XSD_NAMESPACE,
  formatAttributes,
} from "@xmlez/xsd";
import { expressionOf } from "../simple.js";
import type { Context, ObjectDecl, Prop, Source } from "./decl.js";
import { addProp, attributeKey, mostCommon, sameAttribute, textProp } from "./props.js";
import { warnSharedKinds } from "./kinds.js";
import { headOf } from "./substitution.js";
import { restrictedInfo, simpleInfoOfNode, simpleInfoOfRef } from "./simple-info.js";
import { ensureAnyType, typeReference } from "./type-refs.js";
import { readAttributes, inheritedAttributes } from "./attributes.js";
import { allMembers, readParticle } from "./particles.js";
import { hasMixedContent, isMixed, particleOf } from "./mixed-content.js";
import { type ContentLevel, arraysOf, levelsOf } from "./ordered-arrays.js";
import { orderedContentOf } from "./ordered-parts.js";
import { moveWildcardLast } from "./wildcards.js";
import type { GeneratorState } from "./state.js";

const ONCE = { min: 1, max: 1 } as const;

/** What a declaration gets from a type or element. */
export interface Body {
  readonly extends?: string;
  readonly props: Prop[];
  readonly source?: Source;
}

/** Reads the content of the types that an ordered type cannot extend, before its own. */
function readBaseContent(
  state: GeneratorState,
  levels: readonly ContentLevel[],
  ordered: Context["ordered"],
  props: Prop[],
): void {
  // The base types give the diagnostics.
  state.quiet++;
  for (const { node, context } of levels.slice(0, -1)) {
    const particle = particleOf(node);
    if (particle !== undefined && !hasMixedContent(state, node, context.document)) {
      readParticle(state, particle, ONCE, { ...context, ordered }, props, new Set());
    }
  }
  state.quiet--;
}

function complexBody(state: GeneratorState, node: ComplexType, outer: Context): Body {
  const props: Prop[] = [];
  const content = node.content;
  const plan = orderedContentOf(state, node, outer.document);
  const levels = plan === undefined ? [] : levelsOf(state, plan.order, outer);
  const ordered = plan === undefined ? undefined : arraysOf(state, plan, levels);
  const context: Context = { ...outer, ordered };
  const source: Source = { node, context: outer, ordered: plan };
  let base: string | undefined;
  if (content?.kind === "simpleContent") {
    const derivation = content.derivation;
    readAttributes(state, derivation.attributes, derivation.anyAttribute, context, props);
    const type = typeReference(state, derivation.base, context);
    if (type.complex) {
      base = type.name;
    } else {
      const info =
        derivation.kind === "restriction"
          ? restrictedInfo(
              state,
              simpleInfoOfRef(state, derivation.base, context),
              derivation,
              context,
            )
          : undefined;
      addProp(props, {
        ...textProp(
          info === undefined
            ? { type: type.name, simple: type.simple }
            : { type: expressionOf(info), simple: { info, named: false } },
        ),
        ...(state.roundTrip
          ? {
              xsd: [
                `@xsdAttributes ${formatAttributes([
                  ["type", state.qnameOf(derivation.base, context.document)],
                ])}`,
              ],
            }
          : {}),
      });
    }
    return { ...(base === undefined ? {} : { extends: base }), props, source };
  }
  const mixed = isMixed(node);
  const particle = particleOf(node);
  const orderedMixed = hasMixedContent(state, node, context.document);
  if (mixed && particle !== undefined && !orderedMixed) {
    state.warn(
      context,
      "mixed content in an extension is not supported; text between child elements is not modelled",
    );
  }
  if (content === undefined) {
    readAttributes(state, node.attributes, node.anyAttribute, context, props);
  } else {
    const derivation = content.derivation;
    const key = state.set.resolveQName(derivation.base, context.document);
    const isAnyType = key === `{${XSD_NAMESPACE}}anyType`;
    if (derivation.kind === "extension") {
      if (!isAnyType) {
        base = typeReference(state, derivation.base, context).name;
      }
      if (plan?.isStandalone === true) {
        readBaseContent(state, levels, ordered, props);
      }
      readAttributes(state, derivation.attributes, derivation.anyAttribute, context, props);
    } else {
      const prohibited = readAttributes(
        state,
        derivation.attributes,
        derivation.anyAttribute,
        context,
        props,
      );
      if (!isAnyType && key !== undefined) {
        for (const inherited of inheritedAttributes(state, key)) {
          if (
            !prohibited.has(attributeKey(inherited.namespace, inherited.xmlName ?? "")) &&
            !props.some((prop) => sameAttribute(prop, inherited))
          ) {
            addProp(props, { ...inherited });
          }
        }
      }
    }
  }
  if (orderedMixed && particle !== undefined) {
    const members = allMembers(state, particle, context, props, new Set());
    if (members.length > 0) {
      const union: Prop = {
        name: "content",
        tag: "element",
        type: "",
        members,
        text: true,
        optional: true,
        array: true,
      };
      addProp(props, union);
      warnSharedKinds(state, union, context);
      moveWildcardLast(props);
    }
  } else if (particle !== undefined) {
    readParticle(state, particle, ONCE, context, props, new Set());
  }
  // Whether it stays is known when all types are: see `settleMixedText`.
  if (mixed && !props.some((prop) => prop.tag === "element" || prop.tag === "any")) {
    addProp(props, { ...textProp({ type: "string" }), optional: true });
  }
  return { ...(base === undefined ? {} : { extends: base }), props, source };
}

/**
 * Gives a type declaration its namespace. xml-docs puts elements in the
 * namespace of the type that declares them; the most common one becomes the
 * type's, the others are tagged.
 */
export function settleNamespace(
  state: GeneratorState,
  decl: ObjectDecl,
  document: SchemaDocument,
): void {
  const namespace = mostCommon(
    decl.props
      .filter((prop) => prop.tag === "element" && prop.members === undefined)
      .map((prop) => prop.namespace),
  );
  if (namespace !== undefined) {
    decl.namespace = namespace;
    state.prefixFor(namespace, document);
  }
}

/** Builds a type declaration and settles its namespace. */
export function fillComplex(
  state: GeneratorState,
  decl: ObjectDecl,
  node: ComplexType,
  context: Context,
): void {
  Object.assign(decl, complexBody(state, node, context));
  settleNamespace(state, decl, context.document);
}

/** What a global element's declaration contains: a base type, or properties. */
export function elementContent(
  state: GeneratorState,
  node: Element,
  context: Context,
  depth = 0,
): Body {
  if (node.typeDefinition?.kind === "complexType") {
    return complexBody(state, node.typeDefinition, context);
  }
  // A substitution group member does not take its head's default.
  const values = depth === 0 ? node : undefined;
  if (node.typeDefinition?.kind === "simpleType") {
    const info = simpleInfoOfNode(state, node.typeDefinition, context);
    return {
      props: [textProp({ type: expressionOf(info), simple: { info, named: false } }, values)],
    };
  }
  if (node.type !== undefined) {
    const type = typeReference(state, node.type, context);
    return type.complex
      ? { extends: type.name, props: [] }
      : { props: [textProp({ type: type.name, simple: type.simple }, values)] };
  }
  const head = headOf(state, node, context.document);
  if (head !== undefined && depth < 16) {
    return elementContent(state, head.node, { ...context, document: head.document }, depth + 1);
  }
  return { extends: ensureAnyType(state), props: [] };
}

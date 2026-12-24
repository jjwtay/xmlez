/** Settles which mixed types have a property for their text, and its name. */

import type { ObjectDecl, Prop } from "./decl.js";
import { freeName } from "./props.js";
import type { GeneratorState } from "./state.js";

/** The property for the text of a mixed type, which `complexBody` gives to each one without content of its own. */
function mixedTextOf(decl: ObjectDecl): Prop | undefined {
  return decl.source === undefined || decl.source.node.content?.kind === "simpleContent"
    ? undefined
    : decl.props.find((prop) => prop.tag === "text");
}

function hasParticle(decl: ObjectDecl): boolean {
  const node = decl.source?.node;
  const particle =
    node?.content?.kind === "complexContent" ? node.content.derivation.particle : node?.particle;
  return particle !== undefined;
}

const isTextRead = (prop: Prop): boolean =>
  prop.tag === "text" || prop.tag === "any" || prop.text === true;

const hasAny = ({ props }: ObjectDecl): boolean => props.some((prop) => prop.tag === "any");

/** The declarations that a declaration extends, the nearest one first. */
function basesOf(decl: ObjectDecl, byName: ReadonlyMap<string, ObjectDecl>): readonly ObjectDecl[] {
  const bases = new Set<ObjectDecl>();
  for (
    let base = byName.get(decl.extends ?? "");
    // A type that extends itself is not valid.
    base !== undefined && base !== decl && !bases.has(base);
    base = byName.get(base.extends ?? "")
  ) {
    bases.add(base);
  }
  return [...bases];
}

/**
 * Whether the text is left to the types that extend this one. Theirs is in
 * its place among the nodes of an `xs:any`, which a text property here would
 * take it out of.
 */
function isLeftToExtensions(
  decl: ObjectDecl,
  extensions: readonly ObjectDecl[],
  byName: ReadonlyMap<string, ObjectDecl>,
): boolean {
  if (!extensions.some(hasAny)) {
    return false;
  }
  if (hasParticle(decl)) {
    return true;
  }
  // It has a text property today, which stays where text would be lost: when
  // the type is used by itself, or an extension has no other place for it.
  return (
    decl.source?.node.abstract === true &&
    extensions.every(
      (extension) =>
        !extension.props.some((prop) => prop.tag === "element") ||
        [extension, ...basesOf(extension, byName)].some(hasAny),
    )
  );
}

/**
 * Leaves out the text properties of mixed types whose text another property
 * reads: one of a type that they extend, or the `xs:any` of a type that
 * extends them. Names the others so that no extension has to rename a
 * property. To be called when all declarations are built, and before
 * `settleInherited`.
 */
export function settleMixedText(state: GeneratorState): void {
  const decls = state.decls.filter((decl) => decl.form === "object");
  const byName = new Map(decls.map((decl) => [decl.name, decl]));
  const mixed = decls
    .filter((decl) => mixedTextOf(decl) !== undefined)
    .map((decl) => ({ decl, bases: basesOf(decl, byName) }))
    // What a type inherits has to be settled first.
    .toSorted((a, b) => a.bases.length - b.bases.length);
  for (const { decl, bases } of mixed) {
    const text = mixedTextOf(decl);
    if (text === undefined) {
      continue;
    }
    const others = decl.props.filter((prop) => prop !== text);
    if (bases.some((base) => base.props.some(isTextRead))) {
      decl.props = others;
      continue;
    }
    const extensions = decls.filter((other) => basesOf(other, byName).includes(decl));
    if (isLeftToExtensions(decl, extensions, byName)) {
      decl.props = others;
      if (decl.source !== undefined && hasParticle(decl) && decl.source.node.abstract !== true) {
        state.warn(
          decl.source.context,
          "its text is not modelled, since a type that extends it has content of its own",
        );
      }
      continue;
    }
    // Without a particle, it has the name that it always had.
    if (hasParticle(decl)) {
      const related = [...bases, ...extensions].flatMap((other) =>
        other.props.filter((prop) => prop !== mixedTextOf(other)),
      );
      text.name = freeName([...others, ...related], { ...text, name: "value" });
    }
  }
}

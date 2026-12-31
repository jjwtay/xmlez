/** Writes `@xmlDefault` on the properties that the option `xmlDefaults` names. */

import type { ObjectDecl, Prop } from "./decl.js";
import {
  type DefaultName,
  defaultText,
  isFor,
  meanings,
  ownName,
  parseDefaultName,
  renamed,
} from "./default-names.js";
import { type NamedType, originalOf, typeNamed } from "./named-types.js";
import type { GeneratorState } from "./state.js";
import { propertyName } from "../text.js";

/** The property that a copy was made of, or the property itself. */
function sourceOf(prop: Prop): Prop {
  return prop.copyOf === undefined ? prop : sourceOf(prop.copyOf);
}

/** Several object types: members of a union, or the types that `xsi:type` chooses from. */
function isObjectUnion(prop: Prop): boolean {
  return prop.members !== undefined || (prop.simple === undefined && prop.type.includes(" | "));
}

const UNION = "is a union of object types, and only one type can have a default";

/** Why a property cannot have a default, or `undefined` when it can. */
function problemOf(prop: Prop): string | undefined {
  if (prop.array) {
    return "is repeated, and only a single element can have a default";
  }
  if (prop.optional) {
    return "is optional, and only a required value can have a default";
  }
  return isObjectUnion(prop) ? UNION : undefined;
}

/** A type with what `xs:redefine` made it from, which has no name of its own in the schema. */
function withOriginals(state: GeneratorState, type: NamedType): readonly NamedType[] {
  const original = originalOf(state.set, type, state.separated.originals);
  return original === undefined ? [type] : [type, ...withOriginals(state, original)];
}

function objectsOf(state: GeneratorState): readonly ObjectDecl[] {
  return state.decls.filter((decl) => decl.form === "object");
}

/**
 * The declarations with the properties of a type and of its originals. One type
 * can have several, when elements take that of the head of their group.
 */
function declsOf(state: GeneratorState, type: NamedType): readonly ObjectDecl[] {
  const nodes = withOriginals(state, type).map(({ node }) => node);
  return objectsOf(state).filter(
    ({ source }) => source !== undefined && nodes.includes(source.node),
  );
}

/** The properties that a declaration has from the types it extends, or copies of theirs. */
function inheritedBy(state: GeneratorState, decl: ObjectDecl): readonly Prop[] {
  const base = objectsOf(state).find(({ name }) => name === decl.extends);
  return [
    ...decl.props.filter((prop) => prop.copyOf !== undefined),
    ...(base === undefined ? [] : [...base.props, ...inheritedBy(state, base)]),
  ];
}

/** The type that declares a property, by the name that the option has for it. */
function declaringType(state: GeneratorState, prop: Prop): string | undefined {
  const source = sourceOf(prop);
  return [...state.set.types.values()]
    .filter(({ key }) => !state.separated.originals.has(key))
    .find(
      ({ key, node, document }) =>
        node.kind === "complexType" &&
        declsOf(state, { name: key, node, document }).some(({ props }) => props.includes(source)),
    )?.key;
}

/** The error for a name that no property of the type itself has. */
function notDeclared(
  state: GeneratorState,
  name: DefaultName,
  decls: readonly ObjectDecl[],
): Error {
  const inherited = decls
    .flatMap((decl) => inheritedBy(state, decl))
    .find((prop) => isFor(name, prop));
  const type = inherited === undefined ? undefined : declaringType(state, inherited);
  if (type !== undefined) {
    return new Error(
      `xmlDefaults: "${name.name}" is declared by its base type: name "${renamed(name, { type })}"`,
    );
  }
  // The property for the head of a substitution group is a union of the members.
  const isHead =
    name.tag === "element" &&
    decls.some(({ props }) =>
      props.some((prop) => prop.members !== undefined && prop.name === propertyName(name.local)),
    );
  return new Error(
    isHead
      ? `xmlDefaults: "${name.name}" ${UNION}`
      : `xmlDefaults: the type "${name.type}" has no ${name.tag} "${ownName(name)}"`,
  );
}

/** The property that a name means in one of the declarations of its type. */
function propertyOf(name: DefaultName, decl: ObjectDecl): Prop | undefined {
  const found = decl.props.filter((prop) => prop.copyOf === undefined && isFor(name, prop));
  if (found.length > 1) {
    const [first, second] = meanings(name, found);
    throw new Error(
      `xmlDefaults: "${name.name}" names two ${name.tag}s: name "${first ?? ""}" or "${second ?? ""}"`,
    );
  }
  return found[0];
}

/**
 * Gives the properties that are named their defaults, and the copies of them
 * that can have one. Runs when the properties of all declarations are settled.
 * Throws for a name that no property has, or one that cannot have a default.
 */
export function addXmlDefaults(
  state: GeneratorState,
  defaults: Readonly<Record<string, unknown>>,
): void {
  for (const [text, value] of Object.entries(defaults)) {
    const name = parseDefaultName(text);
    const xmlDefault = defaultText(text, value);
    const type = typeNamed(state.set, name.type, "xmlDefaults");
    const decls = type === undefined ? [] : declsOf(state, type);
    const props = decls.flatMap((decl) => propertyOf(name, decl) ?? []);
    if (props.length === 0) {
      throw notDeclared(state, name, decls);
    }
    for (const prop of props) {
      const problem = problemOf(prop);
      if (problem !== undefined) {
        throw new Error(`xmlDefaults: "${text}" ${problem}`);
      }
      prop.xmlDefault = xmlDefault;
      for (const copy of objectsOf(state).flatMap(({ props: others }) => others)) {
        if (sourceOf(copy) === prop && problemOf(copy) === undefined) {
          copy.xmlDefault = xmlDefault;
        }
      }
    }
  }
}

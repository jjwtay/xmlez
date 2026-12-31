/** Settles the properties of each declaration with those of the types it extends. */

import { expressionOf, numberType } from "../simple.js";
import type { ObjectDecl, Prop } from "./decl.js";
import { settleNamespace } from "./complex.js";
import { warnSharedKinds } from "./kinds.js";
import { warnContentOrder } from "./order-warnings.js";
import { withNilType } from "./member-types.js";
import { inSchemaOrder } from "./ordered-arrays.js";
import { addProp, mergedProp, sameAttribute, sameElement } from "./props.js";
import { keepNilAttributes } from "./nil-attributes.js";
import { moveWildcardLast } from "./wildcards.js";
import type { GeneratorState } from "./state.js";

/** Whether a property is for elements, other than the list of a type with mixed content. */
const isElementOrWildcard = (prop: Prop): boolean =>
  (prop.tag === "element" && prop.text !== true) || prop.tag === "any";

/** Whether an extension's property is the base type's, declared again: a wildcard or an attribute. */
function isRedeclared(own: Prop, inherited: Prop): boolean {
  return own.tag === "attribute"
    ? sameAttribute(own, inherited)
    : (own.tag === "any" || own.tag === "anyAttribute") && own.tag === inherited.tag;
}

/**
 * The extension's property as an array that also has the base type's
 * occurrences, or `undefined` when it cannot have the place of the base type's:
 * TypeScript lets an extension only narrow a type.
 */
function asArray(own: Prop, base: readonly Prop[]): Prop | undefined {
  const [inherited, ...others] = base.filter((prop) => sameElement(prop, own));
  if (
    inherited === undefined ||
    !inherited.array ||
    others.length > 0 ||
    (inherited.members === undefined) !== (own.members === undefined)
  ) {
    return undefined;
  }
  const merged = { ...mergedProp(inherited, own), xsd: own.xsd };
  return merged.type === inherited.type &&
    merged.members?.length === inherited.members?.length &&
    merged.members?.every(
      (member, index) => member.nillable === inherited.members?.[index]?.nillable,
    ) !== false &&
    (merged.nillable === true) === (inherited.nillable === true)
    ? merged
    : undefined;
}

/**
 * Gives an attribute that a restriction declares again the TypeScript type of
 * the base type's, where its own facets would make it another one: a property
 * can only narrow the one it replaces.
 */
function keepNumbers(own: Prop, inherited: Prop): void {
  const info = own.simple?.info;
  const base = inherited.simple?.info;
  if (info?.exact !== true || info.category !== "number" || base === undefined) {
    return;
  }
  if (base.category === "string") {
    own.simple = { info: { category: "string" }, named: false };
    own.type = "string";
  } else if (base.category === "number" && numberType(base) !== numberType(info)) {
    const kept = { ...info, readAs: numberType(base) };
    own.simple = { info: kept, named: false };
    own.type = expressionOf(kept);
  }
}

/**
 * The extension's properties beside the base type's: arrays for the elements
 * that both have, and other names for what only has the same name. `undefined`
 * when an element cannot be declared again.
 */
function besideBase(props: readonly Prop[], base: readonly Prop[]): Prop[] | undefined {
  const arrays = new Map<Prop, Prop>();
  const seen = new Set<string>();
  for (const own of props) {
    if (base.some((prop) => sameElement(prop, own))) {
      const merged = asArray(own, base);
      if (merged === undefined || seen.has(merged.name)) {
        return undefined;
      }
      seen.add(merged.name);
      arrays.set(own, merged);
    }
  }
  const all = [...base];
  return props.map((own) => {
    const merged = arrays.get(own);
    const inherited = base.find((prop) => isRedeclared(own, prop));
    if (merged !== undefined) {
      return merged;
    }
    if (inherited !== undefined) {
      own.name = inherited.name;
      keepNumbers(own, inherited);
    } else {
      addProp(all, own);
    }
    return own;
  });
}

/** The properties of an extension that is written without `extends`: the base type's, then its own. */
function withBase(state: GeneratorState, props: readonly Prop[], base: readonly Prop[]): Prop[] {
  const all = base.map((prop): Prop => ({ ...prop, copyOf: prop }));
  /** What only the base type has. */
  const inherited = new Set<Prop>(all);
  for (const own of props) {
    const redeclared = all.find((prop) => isRedeclared(own, prop));
    if (redeclared === undefined) {
      const added = addProp(all, own);
      if (added !== own) {
        // What is in a union has its tags in the content model.
        added.xsd = added.members === undefined ? own.xsd : undefined;
        // Both types declare it.
        added.copyOf = undefined;
      }
      continue;
    }
    inherited.delete(redeclared);
    all[all.indexOf(redeclared)] = { ...own, name: redeclared.name };
    if (own.tag === "any") {
      moveWildcardLast(all);
    }
  }
  if (state.roundTrip) {
    for (const prop of inherited) {
      prop.xsd = ["@xsdInherited", ...(prop.xsd ?? [])];
    }
  }
  // The element's own kind is first, before what its type has.
  return [
    ...all.filter((prop) => prop.tag === "kind"),
    ...all.filter((prop) => prop.tag !== "kind"),
  ];
}

/** Makes the `@xsd*` tags of a declaration again, for its settled properties. */
function describeAgain(state: GeneratorState, decl: ObjectDecl, isCopied: boolean): void {
  const [tag] = decl.xsd ?? [];
  if (tag === undefined || decl.contentXsd === undefined || decl.source === undefined) {
    return;
  }
  const { node, context } = decl.source;
  const base = node.content?.derivation.base;
  // The first time gave the diagnostics.
  state.quiet++;
  decl.xsd = [
    tag,
    ...(isCopied && base !== undefined
      ? [`@xsdExtension ${state.qnameOf(base, context.document)}`]
      : []),
    ...decl.contentXsd(),
  ];
  state.quiet--;
}

/**
 * Settles what clashes between each declaration and the types it extends, base
 * types first, and warns about orders that are lost.
 *
 * An element that both have is read by one array. When the base type has a
 * single value there, or another union, an array cannot replace it, and the
 * declaration gets the base type's properties instead of `extends`.
 */
export function settleInherited(state: GeneratorState): void {
  const decls = state.decls
    .filter((decl) => decl.form === "object")
    .toSorted((a, b) => a.order - b.order || a.seq - b.seq);
  const byName = new Map(decls.map((decl) => [decl.name, decl]));
  /** The properties of each settled declaration and its base types, in the order they are written in. */
  const settled = new Map<ObjectDecl, readonly Prop[]>();
  const settle = (decl: ObjectDecl): readonly Prop[] => {
    const known = settled.get(decl);
    if (known !== undefined) {
      return known;
    }
    // For a type that extends itself, which is not valid.
    settled.set(decl, decl.props);
    const parent = decl.extends === undefined ? undefined : byName.get(decl.extends);
    const base = parent === undefined ? [] : settle(parent);
    const ordered = decl.source?.ordered;
    if (base.length > 0) {
      const props = ordered?.isStandalone === true ? undefined : besideBase(decl.props, base);
      decl.props =
        props ??
        withBase(
          state,
          decl.props,
          // It has the elements of its base types already.
          ordered?.isStandalone === true ? base.filter((prop) => !isElementOrWildcard(prop)) : base,
        );
      if (props === undefined) {
        delete decl.extends;
        if (decl.root === undefined && decl.source !== undefined) {
          settleNamespace(state, decl, decl.source.context.document);
        }
      }
      describeAgain(state, decl, props === undefined);
    }
    if (ordered !== undefined) {
      decl.props = inSchemaOrder(decl.props, ordered.order);
    }
    if (decl.source !== undefined) {
      const { context } = decl.source;
      for (const prop of decl.props) {
        if (prop.members !== undefined) {
          prop.members = prop.members.map((member) => withNilType(state, member, context));
        }
      }
    }
    const names = new Set(decl.props.map((prop) => prop.name));
    const written =
      decl.extends === undefined
        ? decl.props
        : [...base.filter((prop) => !names.has(prop.name)), ...decl.props];
    settled.set(decl, written);
    if (decl.source !== undefined) {
      for (const prop of decl.props) {
        warnSharedKinds(state, prop, decl.source.context);
      }
      warnContentOrder(state, decl.source, written, base);
    }
    return written;
  };
  for (const decl of decls) {
    settle(decl);
  }
  if (state.keepNilAttributes) {
    keepNilAttributes(state, settled);
  }
}

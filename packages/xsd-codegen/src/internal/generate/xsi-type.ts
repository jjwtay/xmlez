/** Unions of wrapper types for elements whose type can be named with `xsi:type`. */

import { type Element, splitClarkName } from "@xmlez/xsd";
import type { Context, ObjectDecl, Prop } from "./decl.js";
import { wrapperXsd } from "./xsd-element-tags.js";
import type { GeneratorState } from "./state.js";

/** Every complex type derived from `key`, directly or not, in schema order. */
function derivedFrom(state: GeneratorState, key: string): string[] {
  if (state.derivations === undefined) {
    state.derivations = new Map();
    for (const component of state.set.types.values()) {
      const derivation =
        component.node.kind === "complexType" ? component.node.content?.derivation : undefined;
      const base =
        derivation === undefined
          ? undefined
          : state.set.resolveQName(derivation.base, component.document);
      if (base !== undefined && base !== component.key) {
        state.derivations.set(base, [...(state.derivations.get(base) ?? []), component.key]);
      }
    }
  }
  const found: string[] = [];
  const queue = [key];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const child of state.derivations.get(next) ?? []) {
      if (child !== key && !found.includes(child)) {
        found.push(child);
        queue.push(child);
      }
    }
  }
  return found;
}

/** The property that names a type for `xsi:type`: optional for the declared type. */
export function typeProp(state: GeneratorState, key: string, optional: boolean): Prop {
  const { namespace, local } = splitClarkName(key);
  const component = state.set.types.get(key);
  if (namespace !== undefined && component !== undefined) {
    state.prefixFor(namespace, component.document);
  }
  return {
    name: "xsiType",
    tag: "type",
    type: JSON.stringify(local),
    namespace,
    optional,
    array: false,
  };
}

/** A declaration extending the type with its `@xmlType`: optional for the default member. */
function typeWrapper(state: GeneratorState, key: string, isDefault: boolean): string {
  const cacheKey = `${isDefault ? "default" : "typed"} ${key}`;
  const existing = state.typeWrappers.get(cacheKey);
  if (existing !== undefined) {
    return existing;
  }
  const typeName = state.resolve.type(key);
  const name = state.reserve(`${typeName}${isDefault ? "Default" : "Typed"}`, "Type");
  state.typeWrappers.set(cacheKey, name);
  const component = state.set.types.get(key);
  state.addDecl<ObjectDecl>({
    seq: state.decls.length,
    form: "object",
    name,
    order: component === undefined ? 0 : state.orderOf(component.node),
    extends: typeName,
    ...wrapperXsd(state),
    props: [typeProp(state, key, isDefault)],
  });
  return name;
}

/** The types an element can have: its named complex type, and those derived from it. */
interface TypeChoice {
  /** The declared type, unless it is abstract. */
  readonly declared: string | undefined;
  readonly derived: readonly string[];
}

/** The types that `xsi:type` chooses from; `undefined` when no type derives from the element's. */
export function typeChoice(
  state: GeneratorState,
  node: Element,
  context: Context,
): TypeChoice | undefined {
  if (node.type === undefined || node.typeDefinition !== undefined) {
    return undefined;
  }
  const key = state.set.resolveQName(node.type, context.document);
  const component = key === undefined ? undefined : state.set.types.get(key);
  if (key === undefined || component?.node.kind !== "complexType") {
    return undefined;
  }
  const derived = derivedFrom(state, key);
  if (derived.length === 0) {
    return undefined;
  }
  const concrete = (member: string): boolean => {
    const type = state.set.types.get(member)?.node;
    return type?.kind === "complexType" && type.abstract !== true;
  };
  return { declared: concrete(key) ? key : undefined, derived: derived.filter(concrete) };
}

/**
 * For an element of a named complex type that other types derive from: a
 * union that `xsi:type` chooses from, the declared type (unless abstract)
 * being the default.
 */
export function typedUnion(
  state: GeneratorState,
  node: Element,
  context: Context,
): { readonly type: string } | undefined {
  const { declared, derived = [] } = typeChoice(state, node, context) ?? {};
  const members = [
    ...(declared === undefined ? [] : [typeWrapper(state, declared, true)]),
    ...derived.map((member) => typeWrapper(state, member, false)),
  ];
  return members.length === 0 ? undefined : { type: members.join(" | ") };
}

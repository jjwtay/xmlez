/** Gives the types of nil elements the attributes of the elements' types, for `nilAttributes: "keep"`. */

import { numberTags } from "../simple.js";
import type { Context, ObjectDecl, Prop } from "./decl.js";
import { sameAttribute } from "./props.js";
import { schemaTags } from "./schema-tags.js";
import { wrapperXsd } from "./xsd-element-tags.js";
import type { GeneratorState } from "./state.js";

/** Whether both are the same attribute, or both the wildcard for the other attributes. */
function isSame(a: Prop, b: Prop): boolean {
  return a.tag === "attribute" ? sameAttribute(a, b) : a.tag === b.tag;
}

/** What the tags of an attribute say about its values, to compare two of the same type. */
function valueTags(prop: Prop): string {
  const numbers = prop.simple === undefined ? [] : numberTags(prop.simple.info);
  return JSON.stringify([numbers, schemaTags(prop), prop.xsd ?? []]);
}

/**
 * One attribute that takes what each of the declarations allows, since a nil
 * element can be of any of their types. It is required only when all of them
 * require it, and has no tags that only some of them have.
 */
function widened(first: Prop, others: readonly Prop[]): Prop {
  const optional = first.optional || others.some((other) => other.optional);
  const isSameType = others.every((other) => other.type === first.type);
  // Types that extend another have the same property.
  const copyOf = others.every((other) => other === first) ? first : undefined;
  if (isSameType && others.every((other) => valueTags(other) === valueTags(first))) {
    return { ...first, optional, copyOf };
  }
  return {
    ...first,
    optional,
    copyOf,
    type: isSameType ? first.type : "string",
    simple: undefined,
    defaultValue: undefined,
    fixedValue: undefined,
    xsd: undefined,
  };
}

/** The attributes that all of the types have, given the properties of each. */
function sharedAttributes(types: readonly (readonly Prop[])[]): Prop[] {
  const [first = [], ...others] = types.map((props) =>
    props.filter(({ tag }) => tag === "attribute" || tag === "anyAttribute"),
  );
  return first.flatMap((prop) => {
    const same = others.flatMap(
      (other) => other.find((candidate) => isSame(prop, candidate)) ?? [],
    );
    return same.length === others.length ? [widened(prop, same)] : [];
  });
}

/** Runs when the properties of all declarations are settled; `settled` has them with the inherited ones. */
export function keepNilAttributes(
  state: GeneratorState,
  settled: ReadonlyMap<ObjectDecl, readonly Prop[]>,
): void {
  const byName = new Map([...settled].map(([decl, props]) => [decl.name, { decl, props }]));

  /**
   * The attributes for the nil type of an element. None, with a warning, when
   * a type has a property `nil`, which would not tell the nil type apart.
   */
  const attributesFor = (
    types: readonly string[],
    xmlName: string,
    context: Context | undefined,
  ): Prop[] => {
    const props = types.map((type) => byName.get(type)?.props ?? []);
    const attributes = sharedAttributes(props);
    if (attributes.length === 0 || !props.flat().some(({ name }) => name === "nil")) {
      return attributes;
    }
    if (context !== undefined) {
      state.warn(
        context,
        `the attributes of "${xmlName}" with xsi:nil are lost, since its type has a property "nil"`,
      );
    }
    return [];
  };

  /** The nil types made here, by the types of the element. */
  const made = new Map<string, string>();
  const nilTypeOf = (prop: Prop, context: Context | undefined): string | undefined => {
    const known = made.get(prop.type);
    if (known !== undefined) {
      return known;
    }
    const types = prop.type.split(" | ");
    const decl = byName.get(types[0] ?? "")?.decl;
    const attributes = attributesFor(types, prop.xmlName ?? prop.name, context);
    if (decl === undefined || attributes.length === 0) {
      return undefined;
    }
    const name = state.reserve(`${decl.name}Nil`, "Type");
    made.set(prop.type, name);
    const nil: Prop = { name: "nil", tag: "nil", type: "true", optional: false, array: false };
    state.addDecl<ObjectDecl>({
      seq: state.decls.length,
      form: "object",
      name,
      order: decl.order,
      namespace: decl.namespace,
      ...wrapperXsd(state),
      props: [nil, ...attributes],
    });
    return name;
  };

  // The nil types of union members were made while the declarations were settled.
  const nilMembers = new Map(
    state.decls.flatMap((decl) => (decl.form === "object" ? [[decl.name, decl] as const] : [])),
  );
  for (const decl of settled.keys()) {
    const context = decl.source?.context;
    for (const prop of decl.props) {
      if (prop.nillable === true && prop.members === undefined) {
        prop.nilType = nilTypeOf(prop, context);
      }
      for (const { types, nilType, xmlName } of prop.members ?? []) {
        const nil = nilType === undefined ? undefined : nilMembers.get(nilType);
        if (nil !== undefined) {
          // Several unions can have the member.
          nilMembers.delete(nil.name);
          nil.props = [...nil.props, ...attributesFor(types, xmlName, context)];
        }
      }
    }
  }
}

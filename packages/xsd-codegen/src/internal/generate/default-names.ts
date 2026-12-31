/** The names and values in the option `xmlDefaults`. */

import { XML_NAMESPACE } from "@xmlez/xsd";
import type { Prop } from "./decl.js";

/** An element or attribute that has a default, as the option names it. */
export interface DefaultName {
  /** The whole name, for messages. */
  readonly name: string;
  /** The Clark name of its type. */
  readonly type: string;
  readonly tag: "element" | "attribute";
  /** `undefined` when the name does not say it, and `""` for none. */
  readonly namespace: string | undefined;
  readonly local: string;
}

const NAME = /^((?:\{[^{}]*\})?[^{}/]+)\/(@?)(?:\{([^{}]*)\})?([^{}/@]+)$/;

export function parseDefaultName(name: string): DefaultName {
  const [, type, at, namespace, local] = NAME.exec(name) ?? [];
  if (type === undefined || local === undefined) {
    throw new Error(
      `xmlDefaults: "${name}" does not name a type and its element or attribute, as in "{namespace}Type/element" or "{namespace}Type/@attribute"`,
    );
  }
  const tag = at === "@" ? "attribute" : "element";
  // The generated types have the prefix in the names of these attributes.
  return tag === "attribute" && namespace === XML_NAMESPACE
    ? { name, type, tag, namespace: undefined, local: `xml:${local}` }
    : { name, type, tag, namespace, local };
}

/** The name of the element or attribute itself, as it was given. */
export function ownName({ namespace, local }: DefaultName): string {
  return namespace === undefined ? local : `{${namespace}}${local}`;
}

/** The same name, but of another type, or in one namespace. */
export function renamed(
  { type, tag, local, namespace }: DefaultName,
  change: { readonly type?: string; readonly namespace?: string },
): string {
  const uri = change.namespace ?? namespace;
  const own = uri === undefined ? local : `{${uri}}${local}`;
  return `${change.type ?? type}/${tag === "attribute" ? "@" : ""}${own}`;
}

/** Whether a property, or a member of its union, is for the element or attribute. */
export function isFor(name: DefaultName, prop: Prop): boolean {
  if (prop.tag !== name.tag) {
    return false;
  }
  return (prop.members ?? [prop]).some(
    ({ xmlName, namespace }) =>
      xmlName === name.local &&
      (name.namespace === undefined || (namespace ?? "") === name.namespace),
  );
}

/** The JSON of a default, which a comment can hold and `JSON.parse` reads as the same value. */
export function defaultText(name: string, value: unknown): string {
  // Only on its own: in an object, `JSON.parse` would round it.
  if (typeof value === "bigint") {
    return String(value);
  }
  let hasJson = true;
  // Without JSON, as for a function, it is undefined.
  const json: string | undefined = JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === "bigint" || (typeof item === "number" && !Number.isFinite(item))) {
      hasJson = false;
      return null;
    }
    return item;
  });
  if (json === undefined || !hasJson) {
    throw new Error(`xmlDefaults: the default of "${name}" is not JSON`);
  }
  return json.replaceAll("@", "\\u0040").replaceAll("`", "\\u0060").replaceAll("*/", "*\\/");
}

/** The Clark names of what a name can mean, when that is more than one. */
export function meanings(name: DefaultName, props: readonly Prop[]): readonly string[] {
  return props.map(({ namespace }) => renamed(name, { namespace: namespace ?? "" }));
}

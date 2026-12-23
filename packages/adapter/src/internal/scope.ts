/** Namespace declarations in scope, and names resolved with them. */

import type { XmlElement } from "../types.js";
import { ATTRIBUTES_KEY, ATTRIBUTE_PREFIX, getAttributes, getTagName } from "./nodes.js";

/** Namespace URIs by prefix; the default namespace has the prefix `""`. */
export type Scope = ReadonlyMap<string, string>;

export const DOCUMENT_SCOPE: Scope = new Map([["xml", "http://www.w3.org/XML/1998/namespace"]]);

function isDeclaration(attribute: string): boolean {
  return attribute === "xmlns" || attribute.startsWith("xmlns:");
}

/** The namespace declarations among an element's attributes. */
export function declarationsOf(element: XmlElement): readonly (readonly [string, string])[] {
  return Object.entries(getAttributes(element)).filter(([name]) => isDeclaration(name));
}

/** The scope inside of an element. */
export function scopeOf(element: XmlElement, parent: Scope): Scope {
  const attributes = element[ATTRIBUTES_KEY];
  // Few elements declare anything: this is called for each element of a document.
  if (
    attributes === undefined ||
    !Object.keys(attributes).some((key) => key.startsWith(`${ATTRIBUTE_PREFIX}xmlns`))
  ) {
    return parent;
  }
  const own = declarationsOf(element).map(
    ([name, uri]) => [name.slice("xmlns:".length), uri] as const,
  );
  return own.length === 0 ? parent : new Map([...parent, ...own]);
}

/** `{uri}local`, or the name as written when it has no namespace or its prefix is not declared. */
function resolve(name: string, prefix: string, scope: Scope): string {
  const uri = scope.get(prefix) ?? "";
  return uri === "" ? name : `{${uri}}${name.slice(name.indexOf(":") + 1)}`;
}

function prefixOf(name: string): string {
  return name.slice(0, Math.max(0, name.indexOf(":")));
}

export function elementName(element: XmlElement, scope: Scope): string {
  const name = getTagName(element);
  return resolve(name, prefixOf(name), scope);
}

/** The attributes by resolved name, without the declarations. One without a prefix has no namespace. */
export function attributesByName(
  element: XmlElement,
  scope: Scope,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(getAttributes(element))
      .filter(([name]) => !isDeclaration(name))
      .map(([name, value]) => {
        const prefix = prefixOf(name);
        return [prefix === "" ? name : resolve(name, prefix, scope), value];
      }),
  );
}

/** The element with more declarations, unless it has its own for a prefix. */
export function withDeclarations(
  element: XmlElement,
  declarations: readonly (readonly [string, string])[],
): XmlElement {
  if (declarations.length === 0) {
    return element;
  }
  const added = declarations.map(([name, uri]) => [`${ATTRIBUTE_PREFIX}${name}`, uri] as const);
  return {
    ...element,
    [ATTRIBUTES_KEY]: { ...Object.fromEntries(added), ...element[ATTRIBUTES_KEY] },
  };
}

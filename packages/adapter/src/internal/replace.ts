/** Replaces elements of a document before it is read. */

import type { XmlDocument, XmlElement, XmlNames, XmlNode, XmlReplacement } from "../types.js";
import { getChildren, getTagName, isXmlText } from "./nodes.js";
import {
  DOCUMENT_SCOPE,
  type Scope,
  attributesByName,
  declarationsOf,
  elementName,
  scopeOf,
  withDeclarations,
} from "./scope.js";

type Replacements = Readonly<Record<string, XmlReplacement>>;

/** Resolves the names of an element and of what is in it. */
function namesOf(element: XmlElement, parent: Scope): XmlNames {
  const scopes = new Map<XmlElement, Scope>();
  const add = (node: XmlNode, outer: Scope): void => {
    if (!isXmlText(node)) {
      const scope = scopeOf(node, outer);
      scopes.set(node, scope);
      getChildren(node).forEach((child) => add(child, scope));
    }
  };
  add(element, parent);
  const inside = scopeOf(element, parent);
  // An element that the function made is not among them.
  const scopeFor = (node: XmlElement): Scope => scopes.get(node) ?? scopeOf(node, inside);
  return {
    nameOf: (node) => elementName(node, scopeFor(node)),
    attributesOf: (node) => attributesByName(node, scopeFor(node)),
  };
}

/** The element with its content replaced: itself when nothing in it is. */
function replaceInside(element: XmlElement, scope: Scope, replacements: Replacements): XmlElement {
  const children = getChildren(element);
  let next: XmlNode[] | undefined;
  for (const [index, child] of children.entries()) {
    const replaced = isXmlText(child) ? child : replaceElement(child, scope, replacements);
    if (replaced !== child) {
      next ??= [...children];
      next[index] = replaced;
    }
  }
  return next === undefined ? element : { ...element, [getTagName(element)]: next };
}

function replaceElement(
  element: XmlElement,
  parent: Scope,
  replacements: Replacements,
): XmlElement {
  const scope = scopeOf(element, parent);
  // Innermost first, so that a replacement is never looked at again.
  const current = replaceInside(element, scope, replacements);
  const name = elementName(current, scope);
  const replace = Object.hasOwn(replacements, name) ? replacements[name] : undefined;
  const replacement = replace?.(current, namesOf(current, parent));
  return replacement === undefined || replacement === current
    ? current
    : withDeclarations(replacement, declarationsOf(current));
}

/**
 * Replaces elements of a document, for a document that has known content in
 * elements that the types do not have: a vendor's wrapper, or another name in an
 * older version. In an adapter's `parse`, it does so before a generated parse
 * function reads the document.
 *
 * - Elements are replaced innermost first, and a replacement is not looked at
 *   again. So a function gets an element whose content is replaced already.
 * - A replacement gets the namespace declarations of the element that it
 *   replaces, unless it has its own for the prefix. Those of elements between
 *   the two are for the function to copy.
 * - Every element with the name is replaced, also in content that the types keep
 *   as it is (`@xmlAny`): the document does not say what that is.
 * - Errors and reports of the parse function have the path of the replacement.
 *   What it has and the types do not is reported to `onReport`.
 * - The read option `namespaceAliases` does not apply to the names here.
 *
 * @param document - The document. It is not changed.
 * @param replacements - The functions, by the name of the elements to replace:
 *   `{namespace-uri}name`, whatever prefix the document has, or `name` for an
 *   element without a namespace.
 * @returns The document with the replacements. What is not replaced is the same object.
 *
 * @example
 * ```ts
 * // <v:bundledItem v:id="a"><item>…</item></v:bundledItem> is read as <item id="a">…</item>
 * const lenient: XmlAdapter = {
 *   parse: (xml) =>
 *     replaceElements(adapter.parse(xml), {
 *       "{urn:vendor}bundledItem": (element, { nameOf, attributesOf }) => {
 *         const item = getChildren(element).find(
 *           (child) => !isXmlText(child) && nameOf(child) === "item",
 *         );
 *         if (item === undefined || isXmlText(item)) {
 *           return undefined;
 *         }
 *         const id = attributesOf(element)["{urn:vendor}id"] ?? "";
 *         return createElement("item", { ...getAttributes(item), id }, getChildren(item));
 *       },
 *     }),
 *   serialize: (document) => adapter.serialize(document),
 * };
 * const order = parseOrder(xml, lenient);
 * ```
 */
export function replaceElements(
  document: XmlDocument,
  replacements: Readonly<Record<string, XmlReplacement>>,
): XmlDocument {
  const [root] = document;
  return [replaceElement(root, DOCUMENT_SCOPE, replacements)];
}

import type { XmlAttributes, XmlElement, XmlNode, XmlText } from "../types.js";

/** Key holding an element's attributes. */
export const ATTRIBUTES_KEY = ":@";
/** Prefix of every attribute key. */
export const ATTRIBUTE_PREFIX = "@_";
/** Key holding a text node's value. */
export const TEXT_KEY = "#text";

/**
 * Creates an {@link XmlElement}. Attribute names are given without the `@_`
 * prefix; it is added here.
 */
export function createElement(
  name: string,
  attributes: Readonly<Record<string, string>> = {},
  children: readonly XmlNode[] = [],
): XmlElement {
  const entries = Object.entries(attributes);
  if (entries.length === 0) {
    return { [name]: children };
  }
  const prefixed: Record<`@_${string}`, string> = {};
  for (const [key, value] of entries) {
    prefixed[`${ATTRIBUTE_PREFIX}${key}`] = value;
  }
  return { [name]: children, [ATTRIBUTES_KEY]: prefixed };
}

/** Creates an {@link XmlText} node. */
export function createText(value: string): XmlText {
  return { [TEXT_KEY]: value };
}

/** Whether a node is a text node. */
export function isXmlText(node: XmlNode): node is XmlText {
  return typeof node[TEXT_KEY] === "string";
}

function tagNameOf(element: XmlElement): string | undefined {
  return Object.keys(element).find((key) => key !== ATTRIBUTES_KEY);
}

/** The element's qualified tag name. Throws if the object has none. */
export function getTagName(element: XmlElement): string {
  const name = tagNameOf(element);
  if (name === undefined) {
    throw new TypeError("XmlElement has no tag name");
  }
  return name;
}

function isNodeList(value: XmlElement[string]): value is readonly XmlNode[] {
  return Array.isArray(value);
}

/** The element's child nodes. */
export function getChildren(element: XmlElement): readonly XmlNode[] {
  const name = tagNameOf(element);
  const children = name === undefined ? undefined : element[name];
  return isNodeList(children) ? children : [];
}

/** The element's attributes, keyed by qualified name without the `@_` prefix. */
export function getAttributes(element: XmlElement): Readonly<Record<string, string>> {
  const attributes: XmlAttributes = element[ATTRIBUTES_KEY] ?? {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith(ATTRIBUTE_PREFIX)) {
      result[key.slice(ATTRIBUTE_PREFIX.length)] = value;
    }
  }
  return result;
}

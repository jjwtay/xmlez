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
  // Called for each element of a document, so without a list of the keys.
  for (const key in element) {
    if (key !== ATTRIBUTES_KEY && Object.hasOwn(element, key)) {
      return key;
    }
  }
  return undefined;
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
  for (const key in attributes) {
    const value = Object.hasOwn(attributes, key) ? attributes[key as `@_${string}`] : undefined;
    if (value !== undefined && key.startsWith(ATTRIBUTE_PREFIX)) {
      const name = key.slice(ATTRIBUTE_PREFIX.length);
      if (name === "__proto__") {
        // An assignment would set the prototype, and lose the attribute.
        Object.defineProperty(result, name, {
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      } else {
        result[name] = value;
      }
    }
  }
  return result;
}

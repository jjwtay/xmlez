import type { XmlDocument, XmlNode } from "../types.js";
import { TEXT_KEY, getAttributes, getChildren, getTagName, isXmlText } from "./nodes.js";

const TEXT_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\r": "&#13;",
};

const ATTRIBUTE_ESCAPES: Readonly<Record<string, string>> = {
  ...TEXT_ESCAPES,
  '"': "&quot;",
  "\t": "&#9;",
  "\n": "&#10;",
};

/**
 * Escapes text content. `>` is escaped so text can never contain `]]>`, and
 * `\r` so it survives XML line-ending normalization.
 */
export function escapeXmlText(value: string): string {
  return value.replace(/[&<>\r]/g, (char) => TEXT_ESCAPES[char] ?? char);
}

/**
 * Escapes a double-quoted attribute value. Tabs and line breaks are escaped so
 * they survive XML attribute-value normalization.
 */
export function escapeXmlAttribute(value: string): string {
  return value.replace(/[&<>"\t\n\r]/g, (char) => ATTRIBUTE_ESCAPES[char] ?? char);
}

function serializeNode(node: XmlNode): string {
  if (isXmlText(node)) {
    return escapeXmlText(node[TEXT_KEY]);
  }
  const name = getTagName(node);
  const attributes = Object.entries(getAttributes(node))
    .map(([key, value]) => ` ${key}="${escapeXmlAttribute(value)}"`)
    .join("");
  const children = getChildren(node);
  if (children.length === 0) {
    return `<${name}${attributes}/>`;
  }
  return `<${name}${attributes}>${children.map(serializeNode).join("")}</${name}>`;
}

/**
 * Serializes a document without an XML declaration. Empty elements are
 * self-closed. Adapters can use it to serialize the same way everywhere.
 *
 * @example
 * ```ts
 * serializeXml([createElement("note", { id: "1" }, [createText("a & b")])]);
 * // '<note id="1">a &amp; b</note>'
 * ```
 */
export function serializeXml(document: XmlDocument): string {
  return serializeNode(document[0]);
}

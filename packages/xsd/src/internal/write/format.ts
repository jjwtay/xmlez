/** Indents serialized schema documents. */

import {
  type XmlAdapter,
  type XmlElement,
  type XmlNode,
  createElement,
  createText,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
} from "@xmlez/adapter";

function pad(level: number): XmlNode {
  return createText(`\n${"  ".repeat(level)}`);
}

/** Indents element-only content, leaving elements with text as they are. */
export function indent(xml: string, adapter: XmlAdapter): string {
  const [root] = adapter.parse(xml);
  const indentElement = (element: XmlElement, depth: number): XmlElement => {
    const children = getChildren(element);
    if (children.length === 0 || children.some(isXmlText)) {
      return element;
    }
    return createElement(getTagName(element), getAttributes(element), [
      ...children.flatMap((child) =>
        isXmlText(child) ? [child] : [pad(depth + 1), indentElement(child, depth + 1)],
      ),
      pad(depth),
    ]);
  };
  return adapter.serialize([indentElement(root, 0)]);
}

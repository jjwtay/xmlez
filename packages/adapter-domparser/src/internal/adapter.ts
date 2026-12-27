import {
  XmlParseError,
  createElement,
  createText,
  serializeXml,
  type XmlAdapter,
  type XmlDocument,
  type XmlElement,
  type XmlNode,
} from "@xmlez/adapter";

import type {
  DomElementLike,
  DomNodeLike,
  DomNodeListLike,
  DomParserAdapterOptions,
  DomParserConstructor,
} from "../types.js";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;

/** Namespaces browsers use for the `<parsererror>` element they emit instead of throwing. */
const PARSER_ERROR_NAMESPACES: ReadonlySet<string> = new Set([
  "http://www.mozilla.org/newlayout/xml/parsererror.xml",
  "http://www.w3.org/1999/xhtml",
]);

function* items<T>(list: DomNodeListLike<T>): Generator<T> {
  for (let index = 0; index < list.length; index++) {
    const item = list.item(index);
    if (item !== null) {
      yield item;
    }
  }
}

function isElement(node: DomNodeLike): node is DomElementLike {
  return node.nodeType === ELEMENT_NODE;
}

function isParserError(element: DomElementLike): boolean {
  return (
    element.nodeName === "parsererror" &&
    element.namespaceURI !== null &&
    PARSER_ERROR_NAMESPACES.has(element.namespaceURI)
  );
}

function convertElement(element: DomElementLike): XmlElement {
  if (isParserError(element)) {
    throw new XmlParseError(element.textContent ?? "Invalid XML");
  }
  const attributes: Record<string, string> = {};
  for (const attribute of items(element.attributes)) {
    if (attribute.name === "__proto__") {
      // Assigning it would set the prototype, which a string cannot do: the value would be lost.
      Object.defineProperty(attributes, attribute.name, {
        value: attribute.value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      attributes[attribute.name] = attribute.value;
    }
  }
  const children: XmlNode[] = [];
  let pendingText = "";
  for (const child of items(element.childNodes)) {
    if (child.nodeType === TEXT_NODE || child.nodeType === CDATA_SECTION_NODE) {
      pendingText += child.nodeValue ?? "";
    } else if (isElement(child)) {
      if (pendingText !== "") {
        children.push(createText(pendingText));
        pendingText = "";
      }
      children.push(convertElement(child));
    }
  }
  if (pendingText !== "") {
    children.push(createText(pendingText));
  }
  return createElement(element.nodeName, attributes, children);
}

function isConstructor(value: unknown): value is DomParserConstructor {
  return typeof value === "function";
}

function resolveDomParser(options: DomParserAdapterOptions): DomParserConstructor {
  if (options.DOMParser !== undefined) {
    return options.DOMParser;
  }
  const global: unknown = Reflect.get(globalThis, "DOMParser");
  if (!isConstructor(global)) {
    throw new Error(
      "DOMParser is not available in this environment. Pass one via createDomParserAdapter({ DOMParser }).",
    );
  }
  return global;
}

/**
 * Creates an {@link XmlAdapter} that parses with a DOMParser into the
 * fast-xml-parser-shaped {@link XmlDocument}, and serializes with `serializeXml`
 * from `@xmlez/adapter`.
 */
export function createDomParserAdapter(options: DomParserAdapterOptions = {}): XmlAdapter {
  return {
    parse(xml: string): XmlDocument {
      const DomParser = resolveDomParser(options);
      let root: DomElementLike | null;
      try {
        root = new DomParser().parseFromString(xml, "application/xml").documentElement;
      } catch (error) {
        throw new XmlParseError(error instanceof Error ? error.message : String(error), {
          cause: error,
        });
      }
      if (root === null) {
        throw new XmlParseError("Document has no root element");
      }
      return [convertElement(root)];
    },
    serialize: serializeXml,
  };
}

/** A {@link XmlAdapter} using `globalThis.DOMParser` (browsers, or a polyfilled global). */
export const domParserAdapter: XmlAdapter = createDomParserAdapter();

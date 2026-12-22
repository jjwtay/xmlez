/** Compares XML documents by namespace, whatever prefixes they are written with. */

import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const XMLNS = "http://www.w3.org/2000/xmlns/";

/** A name with its namespace, for `prefix:local` as resolved at a node. */
function resolved(name: string, lookup: (prefix: string) => string | null): string {
  const colon = name.indexOf(":");
  const uri = lookup(colon === -1 ? "" : name.slice(0, colon)) ?? "";
  return `{${uri}}${name.slice(colon + 1)}`;
}

/** What a document says, without its prefixes and declarations; an undeclared prefix throws. */
export function meaning(xml: string): unknown {
  const read = (
    element: NonNullable<ReturnType<DOMParser["parseFromString"]>["documentElement"]>,
  ): unknown => ({
    name: `{${element.namespaceURI ?? ""}}${element.localName ?? ""}`,
    attributes: Array.from(element.attributes)
      .filter((attribute) => attribute.namespaceURI !== XMLNS)
      .map((attribute) => {
        const isType = attribute.namespaceURI === XSI && attribute.localName === "type";
        return [
          `{${attribute.namespaceURI ?? ""}}${attribute.localName ?? ""}`,
          isType
            ? resolved(attribute.value, (prefix) => element.lookupNamespaceURI(prefix))
            : attribute.value,
        ].join("=");
      })
      .toSorted(),
    children: Array.from(element.childNodes).map((node) =>
      node.nodeType === 1 ? read(node as typeof element) : node.nodeValue,
    ),
  });
  const root = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
    xml,
    "text/xml",
  ).documentElement;
  if (root === null) {
    throw new Error("no root element");
  }
  return read(root);
}

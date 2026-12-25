/** Reads a document with `sax` into the tree of `@xmlez/adapter`. */

import { type XmlDocument, type XmlElement, type XmlNode, XmlParseError } from "@xmlez/adapter";
import { type SAXHandlers, SAXParser } from "sax";

import { forbiddenCharacter } from "./parse/characters.js";
import { doctypeStart } from "./parse/doctype.js";
import { declaredEntities, defineEntities, type Entities } from "./parse/entities.js";
import { failAt, failWith } from "./parse/errors.js";
import { attributeKey } from "./parse/keys.js";
import { checkStrictly, needsStrictCheck } from "./parse/strict.js";

/** The most elements in each other: as many as fast-xml-parser reads. */
const MAX_DEPTH = 102;

const INSTRUCTION_NAME = /^[:A-Z_a-z\u0080-\uFFFF][-.:\w\u0080-\uFFFF]*$/;

/** The document in `xml`. Throws an {@link XmlParseError} when it is not well-formed. */
export function parseXml(xml: string): XmlDocument {
  const forbidden = forbiddenCharacter(xml);
  if (forbidden !== null) {
    const code = forbidden[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
    failAt(xml, forbidden.index, `Character not allowed: U+${code}`);
  }

  const parser = new SAXParser(true, { strictEntities: true, maxTagDepth: MAX_DEPTH });
  const document: XmlElement[] = [];
  /** The children of the open elements around the current one. */
  const parents: XmlNode[][] = [];
  let children: XmlNode[] = document;
  let text = "";
  let mayHaveCdataEnd = false;
  /** The index after the DOCTYPE, or 0 without one. */
  let afterDoctype = 0;
  let entities: Entities = new Map();

  const addText = (): void => {
    if (text === "") return;
    children.push({ "#text": text });
    text = "";
  };
  const failAtTag = (message: string): never => failAt(xml, parser.startTagPosition - 1, message);

  const handlers: SAXHandlers = {
    onerror: (error) => failWith(xml, parser, error),
    ontext: (value) => {
      if (parents.length === 0) return;
      // It can come from `]]&gt;`, which is allowed. That is rare, so it is looked at in the end.
      if (value.includes("]]>")) mayHaveCdataEnd = true;
      text += value;
    },
    oncdata: (value) => {
      text += value;
    },
    onopencdata: () => {
      if (!xml.startsWith("![CDATA[", parser.startTagPosition)) failAtTag("Invalid CDATA section");
    },
    onopentag: ({ name, attributes }) => {
      if (parents.length === 0 && afterDoctype === 0) {
        // sax reads on when the "[" of a DOCTYPE is never closed.
        const start = doctypeStart(xml);
        if (start !== -1) failAt(xml, start, "DOCTYPE is not closed");
      }
      addText();
      let own: Record<`@_${string}`, string> | undefined;
      let isChecked = false;
      for (const key in attributes) {
        const value = attributes[key] ?? "";
        // It can come from `&lt;`, which is allowed. The source of the tag tells.
        if (!isChecked && value.includes("<")) {
          isChecked = true;
          const index = xml.indexOf("<", parser.startTagPosition);
          if (index !== -1 && index < parser.position - 1) {
            failAt(xml, index, 'Unescaped "<" in an attribute value');
          }
        }
        (own ??= {})[attributeKey(key)] = value;
      }
      const content: XmlNode[] = [];
      children.push(own === undefined ? { [name]: content } : { [name]: content, ":@": own });
      parents.push(children);
      children = content;
    },
    onclosetag: () => {
      addText();
      children = parents.pop() ?? document;
    },
    onsgmldeclaration: () => failAtTag("Declaration outside of a DOCTYPE"),
    onprocessinginstruction: ({ name, body }) => {
      // sax takes any white space of Unicode in the declaration.
      if (name === "xml" && /[^\t\r\n -~]/.test(body)) failAtTag("Invalid XML declaration");
      if (!INSTRUCTION_NAME.test(name)) failAtTag("Invalid name of a processing instruction");
    },
    ondoctype: (doctype) => {
      const start = doctypeStart(xml);
      if (start === -1) failAt(xml, 0, "Invalid DOCTYPE");
      afterDoctype = parser.position;
      try {
        entities = declaredEntities(doctype);
      } catch (error) {
        failAt(xml, start, error instanceof Error ? error.message : String(error), error);
      }
      defineEntities(parser.ENTITIES, entities);
    },
  };
  Object.assign(parser, handlers);

  try {
    parser.write(xml).close();
  } catch (error) {
    if (error instanceof XmlParseError) throw error;
    // sax has read the character that ends what is wrong, as the ";" of a reference.
    const index = Math.max(parser.position - 1, 0);
    failAt(xml, index, error instanceof Error ? error.message : String(error), error);
  }
  const [root] = document;
  if (root === undefined) failAt(xml, xml.length, "Document has no root element");
  if (mayHaveCdataEnd || needsStrictCheck(xml)) checkStrictly(xml, afterDoctype, entities);
  return [root];
}

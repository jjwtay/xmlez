/** Errors with the line and column where they are. */

import { XmlParseError } from "@xmlez/adapter";
import type { SAXError, SAXParser } from "sax";

/** Throws an {@link XmlParseError} about the character at `index`, with its line and column from 1. */
export function failAt(xml: string, index: number, message: string, cause?: unknown): never {
  const lines = xml.slice(0, index).split(/\r\n?|\n/);
  const column = (lines.at(-1) ?? "").replace("\uFEFF", "").length + 1;
  throw new XmlParseError(
    `${message} (line ${lines.length}, column ${column})`,
    cause === undefined ? undefined : { cause },
  );
}

/** Throws `error` of `sax` as an {@link XmlParseError} that names the elements and entities. */
export function failWith(xml: string, parser: SAXParser, error: SAXError): never {
  const { cause } = error;
  // sax reads a character before it finds a mistake in it.
  const index = Math.max((cause?.position ?? parser.position) - 1, 0);
  const [message = ""] = error.message.split("\nLine: ");
  if (cause?.closeTag !== undefined) {
    const { openTag, closeTag } = cause;
    const expected =
      openTag === undefined
        ? `Unexpected end tag </${closeTag}>`
        : `Expected the end tag </${openTag}>, found </${closeTag}>`;
    failAt(xml, index, expected, error);
  }
  if (message === "Unclosed root tag" && parser.tag !== null) {
    failAt(xml, index, `Element <${parser.tag.name}> is not closed`, error);
  }
  if (message === "Invalid character entity") {
    const reference = xml.slice(xml.lastIndexOf("&", index), index + 1);
    failAt(xml, index, `Unknown entity ${reference}`, error);
  }
  failAt(xml, index, message, error);
}

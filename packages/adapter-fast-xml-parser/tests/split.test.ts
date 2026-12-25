/** Documents of `splitXml`, read with this adapter. */

import { describe, expect, it } from "vitest";

import { createElement, getChildren, splitXml, XmlParseError, type XmlNode } from "@xmlez/adapter";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

const NS = '<!DOCTYPE c [<!ENTITY ns "urn:c"><!ENTITY v "1">]>';

async function members(xml: string): Promise<XmlNode[]> {
  const read: XmlNode[] = [];
  const documents = splitXml([xml], {
    batchSize: 1,
    roleOf: ({ name }) =>
      name === "{urn:c}c" ? "enter" : name === "{urn:c}member" ? "part" : "keep",
  });
  for await (const document of documents) {
    const [root] = fastXmlParserAdapter.parse(document.xml);
    read.push(...getChildren(root));
  }
  return read;
}

describe("splitXml with fast-xml-parser", () => {
  it("reads what the whole document has, with a namespace and values from entities", async () => {
    const xml = `${NS}<c xmlns="&ns;"><member a="&v;"/><member a="2"/></c>`;
    expect(await members(xml)).toEqual([
      createElement("member", { a: "1" }),
      createElement("member", { a: "2" }),
    ]);
  });

  it("finds an XML declaration that is not valid", async () => {
    const xml = '<?xml type="1.0" encoding="UTF-8"?><c xmlns="urn:c"><member/></c>';
    expect(() => fastXmlParserAdapter.parse(xml)).toThrow(XmlParseError);
    await expect(members(xml)).rejects.toThrow(XmlParseError);
  });

  it("finds what is wrong inside a part", async () => {
    await expect(members('<c xmlns="urn:c"><member><a></b></member></c>')).rejects.toThrow(
      XmlParseError,
    );
  });
});

import { XmlParseError, conformanceCases, createElement, type XmlAdapter } from "@xmlez/adapter";
import { describe, expect, expectTypeOf, it } from "vitest";

import { createFastXmlParserAdapter, fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { XMLParser } from "fast-xml-parser";

describe("fastXmlParserAdapter conformance", () => {
  for (const testCase of conformanceCases) {
    it(`${testCase.kind}: ${testCase.name}`, () => {
      switch (testCase.kind) {
        case "parse":
          expect(fastXmlParserAdapter.parse(testCase.xml)).toEqual(testCase.expected);
          break;
        case "reject":
          expect(() => fastXmlParserAdapter.parse(testCase.xml)).toThrow(XmlParseError);
          break;
        case "roundtrip":
          expect(
            fastXmlParserAdapter.parse(fastXmlParserAdapter.serialize(testCase.document)),
          ).toEqual(testCase.document);
          break;
      }
    });
  }
});

describe("fastXmlParserAdapter", () => {
  it("serializes empty elements as self-closing tags", () => {
    expect(fastXmlParserAdapter.serialize([createElement("a", { b: "1" })])).toBe(`<a b="1"/>`);
  });

  it("returns exactly what fast-xml-parser's XMLParser returns", () => {
    const xml = `<?xml version="1.0"?>\n<r xmlns:p="urn:p" a="1 &amp; 2"> x <p:b c="&#65;"/>\t</r>`;
    const parser = new XMLParser({
      preserveOrder: true,
      ignoreAttributes: false,
      parseTagValue: false,
      parseAttributeValue: false,
      trimValues: false,
      ignoreDeclaration: true,
      htmlEntities: true,
    });
    expect(fastXmlParserAdapter.parse(xml)).toEqual(parser.parse(xml));
  });

  it("serializes XMLParser output directly", () => {
    const parsed: unknown = new XMLParser({ preserveOrder: true, ignoreAttributes: false }).parse(
      `<a k="v"><b>t</b></a>`,
    );
    expect(parsed).toEqual([{ a: [{ b: [{ "#text": "t" }] }], ":@": { "@_k": "v" } }]);
    expect(
      fastXmlParserAdapter.serialize([{ a: [{ b: [{ "#text": "t" }] }], ":@": { "@_k": "v" } }]),
    ).toBe(`<a k="v"><b>t</b></a>`);
  });

  it("includes the parser's message in XmlParseError", () => {
    expect(() => fastXmlParserAdapter.parse("<a></b>")).toThrow(/closing tag/i);
  });

  it("reports the validator's position and keeps its error as the cause", () => {
    let caught: unknown;
    try {
      fastXmlParserAdapter.parse("<a></b>");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(XmlParseError);
    expect(caught).toMatchObject({
      message: expect.stringContaining("(line 1, column 4)"),
      cause: expect.objectContaining({ code: "InvalidTag", line: 1, col: 4 }),
    });
  });

  it("reads documents whose DTD declares #FIXED attribute defaults", () => {
    // fast-xml-validator 1.4.4 rejects #FIXED, which is well-formed XML; the
    // W3C XML Signature schema uses it.
    const xml = `<?xml version="1.0"?>
<!DOCTYPE note [
  <!ATTLIST note version CDATA #FIXED "1">
  <!ENTITY who "Ada">
]>
<note version="1">&who;</note>`;
    expect(fastXmlParserAdapter.parse(xml)).toEqual([
      { note: [{ "#text": "Ada" }], ":@": { "@_version": "1" } },
    ]);
  });

  it("reads documents whose DTD declares unused parameter entities", () => {
    const xml = `<!DOCTYPE note [
  <!ENTITY % p ''>
  <!ENTITY % q "a > b">
  <!ENTITY who "Ada">
]>
<note>&who;</note>`;
    expect(fastXmlParserAdapter.parse(xml)).toEqual([{ note: [{ "#text": "Ada" }] }]);
  });

  it("still rejects a malformed DTD", () => {
    expect(() =>
      fastXmlParserAdapter.parse(`<!DOCTYPE note [ <!ATTLIST note version CDATA #FIXED> ]><note/>`),
    ).toThrow(XmlParseError);
  });

  it("creates independent adapters", () => {
    expect(createFastXmlParserAdapter()).not.toBe(fastXmlParserAdapter);
  });

  it("is an XmlAdapter", () => {
    expectTypeOf(fastXmlParserAdapter).toEqualTypeOf<XmlAdapter>();
    expectTypeOf(createFastXmlParserAdapter).returns.toEqualTypeOf<XmlAdapter>();
  });
});

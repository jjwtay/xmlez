import {
  XmlParseError,
  conformanceCases,
  createElement,
  type XmlAdapter,
  type XmlElement,
} from "@xmlez/adapter";
import { createDomParserAdapter } from "@xmlez/adapter-domparser";
import { DOMParser } from "@xmldom/xmldom";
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

/** `inner` in elements, so that there are `depth` of them. */
const nested = (depth: number, inner: string): string =>
  `${"<a>".repeat(depth - 1)}${inner}${"</a>".repeat(depth - 1)}`;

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

  it.each([
    "toString",
    "hasOwnProperty",
    "valueOf",
    "isPrototypeOf",
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__",
  ])("keeps the name %s, as the DOMParser adapter does", (name) => {
    const dom = createDomParserAdapter({ DOMParser });
    for (const xml of [
      `<${name}/>`,
      `<a><${name}>1</${name}></a>`,
      `<${name}><${name}/></${name}>`,
      `<a ${name}="1"/>`,
    ]) {
      const document = fastXmlParserAdapter.parse(xml);
      expect(document).toEqual(dom.parse(xml));
      expect(fastXmlParserAdapter.serialize(document)).toBe(xml);
    }
  });

  it.each([
    ["an element named constructor", "<a><constructor/></a>", "Invalid name"],
    ["an element named prototype", "<prototype/>", "Invalid name"],
    ["an element named __proto__", "<__proto__/>", "Invalid name"],
    ["a malformed DOCTYPE", '<!DOCTYPE a [<!ENTITY a:b:c "v">]><a/>', "Invalid entity name"],
    ["a processing instruction it cannot read", '<?p a"b?><a/>', "Pi Tag is not closed"],
  ])("throws an XmlParseError with the cause for %s", (_label, xml, message) => {
    let caught: unknown;
    try {
      fastXmlParserAdapter.parse(xml);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(XmlParseError);
    expect(caught).toMatchObject({
      message: expect.stringContaining(message),
      cause: expect.any(Error),
    });
  });

  describe("with nested elements", () => {
    it.each([
      [100, "<a>1</a>"],
      [101, "<a>1</a>"],
      [101, "<a/>"],
      [102, "<a/>"],
    ])("writes what it reads: %i, with %s as the innermost", (depth, inner) => {
      const xml = nested(depth, inner);
      expect(fastXmlParserAdapter.serialize(fastXmlParserAdapter.parse(xml))).toBe(xml);
    });

    it.each([
      [102, "<a>1</a>"],
      [103, "<a/>"],
    ])("does not read more: %i, with %s as the innermost", (depth, inner) => {
      const xml = nested(depth, inner);
      expect(() => fastXmlParserAdapter.parse(xml)).toThrow(XmlParseError);
      expect(() => fastXmlParserAdapter.parse(xml)).toThrow("Maximum nested tags exceeded");
    });

    it("does not write more than 102", () => {
      const tree = (depth: number): XmlElement =>
        createElement("a", {}, depth === 1 ? [] : [tree(depth - 1)]);
      expect(() => fastXmlParserAdapter.serialize([tree(103)])).toThrow(
        "Maximum nested tags exceeded",
      );
    });
  });

  it("creates independent adapters", () => {
    expect(createFastXmlParserAdapter()).not.toBe(fastXmlParserAdapter);
  });

  it("is an XmlAdapter", () => {
    expectTypeOf(fastXmlParserAdapter).toEqualTypeOf<XmlAdapter>();
    expectTypeOf(createFastXmlParserAdapter).returns.toEqualTypeOf<XmlAdapter>();
  });
});

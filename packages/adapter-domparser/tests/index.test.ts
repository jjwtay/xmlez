import { DOMParser as XmldomParser, onErrorStopParsing } from "@xmldom/xmldom";
import { XmlParseError, conformanceCases, type XmlAdapter } from "@xmlez/adapter";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import {
  createDomParserAdapter,
  domParserAdapter,
  type DomParserLike,
} from "@xmlez/adapter-domparser";

/** xmldom configured to stop on recoverable errors too, as browsers do. */
class StrictDomParser extends XmldomParser {
  constructor() {
    super({ onError: onErrorStopParsing });
  }
}

const adapter = createDomParserAdapter({ DOMParser: StrictDomParser });

describe("domParserAdapter conformance", () => {
  for (const testCase of conformanceCases) {
    it(`${testCase.kind}: ${testCase.name}`, () => {
      switch (testCase.kind) {
        case "parse":
          expect(adapter.parse(testCase.xml)).toEqual(testCase.expected);
          break;
        case "reject":
          expect(() => adapter.parse(testCase.xml)).toThrow(XmlParseError);
          break;
        case "roundtrip":
          expect(adapter.parse(adapter.serialize(testCase.document))).toEqual(testCase.document);
          break;
      }
    });
  }
});

it("keeps an attribute named __proto__, also on a nested element", () => {
  const xml = '<a __proto__="x" b="1"><c __proto__="y"/></a>';
  const document = adapter.parse(xml);
  expect(document).toEqual([
    {
      a: [{ c: [], ":@": { "@___proto__": "y" } }],
      ":@": { "@___proto__": "x", "@_b": "1" },
    },
  ]);
  expect(adapter.parse(adapter.serialize(document))).toEqual(document);
  expect(adapter.serialize(document)).toContain('<c __proto__="y"');
});

describe("createDomParserAdapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses globalThis.DOMParser when none is given", () => {
    vi.stubGlobal("DOMParser", StrictDomParser);
    expect(createDomParserAdapter().parse("<a/>")).toEqual([{ a: [] }]);
  });

  it("exports a default adapter backed by globalThis.DOMParser", () => {
    vi.stubGlobal("DOMParser", StrictDomParser);
    expect(domParserAdapter.parse("<a/>")).toEqual([{ a: [] }]);
  });

  it("looks up globalThis.DOMParser lazily", () => {
    const lazy = createDomParserAdapter();
    vi.stubGlobal("DOMParser", StrictDomParser);
    expect(lazy.parse("<a/>")).toEqual([{ a: [] }]);
  });

  it("explains when no DOMParser is available", () => {
    vi.stubGlobal("DOMParser", undefined);
    expect(() => createDomParserAdapter().parse("<a/>")).toThrow(/DOMParser is not available/);
  });

  it("wraps errors thrown by the DOMParser", () => {
    expect(() => adapter.parse("<a></b>")).toThrow(XmlParseError);
  });

  it.each([
    [
      "as the document element (Firefox)",
      "http://www.mozilla.org/newlayout/xml/parsererror.xml",
      false,
    ],
    ["nested in the document element (Chromium/WebKit)", "http://www.w3.org/1999/xhtml", true],
  ])("reports a <parsererror> %s", (_label, namespace, nested) => {
    const errorXml = `<parsererror xmlns="${namespace}">line 1: boom</parsererror>`;
    class BrowserLikeParser implements DomParserLike {
      parseFromString(): ReturnType<DomParserLike["parseFromString"]> {
        return new XmldomParser().parseFromString(
          nested ? `<root>${errorXml}</root>` : errorXml,
          "application/xml",
        );
      }
    }
    const browserLike = createDomParserAdapter({ DOMParser: BrowserLikeParser });
    expect(() => browserLike.parse("<whatever/>")).toThrow(/line 1: boom/);
  });

  it("keeps ordinary elements named parsererror", () => {
    expect(adapter.parse("<parsererror/>")).toEqual([{ parsererror: [] }]);
  });

  it("is an XmlAdapter", () => {
    expectTypeOf(createDomParserAdapter).returns.toEqualTypeOf<XmlAdapter>();
  });
});

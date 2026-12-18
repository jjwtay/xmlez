import { describe, expect, it } from "vitest";

import {
  createElement as el,
  createText as text,
  escapeXmlAttribute,
  escapeXmlText,
  serializeXml,
} from "@xmlez/adapter";

describe("escapeXmlText", () => {
  it("escapes markup characters and carriage returns", () => {
    expect(escapeXmlText(`a&b<c>d"e'f\rg\nh\ti`)).toBe(`a&amp;b&lt;c&gt;d"e'f&#13;g\nh\ti`);
  });
});

describe("escapeXmlAttribute", () => {
  it("escapes markup characters, double quotes and whitespace", () => {
    expect(escapeXmlAttribute(`a&b<c>d"e'f\rg\nh\ti`)).toBe(
      `a&amp;b&lt;c&gt;d&quot;e'f&#13;g&#10;h&#9;i`,
    );
  });
});

describe("serializeXml", () => {
  it("self-closes empty elements", () => {
    expect(serializeXml([el("a")])).toBe("<a/>");
  });

  it("writes attributes in order without the prefix, escaped", () => {
    expect(serializeXml([el("a", { z: "1", b: `"<` })])).toBe(`<a z="1" b="&quot;&lt;"/>`);
  });

  it("writes nested content", () => {
    expect(serializeXml([el("a", {}, [text("x & y"), el("b", {}, [text("z")])])])).toBe(
      "<a>x &amp; y<b>z</b></a>",
    );
  });

  it("accepts literal fast-xml-parser output", () => {
    expect(serializeXml([{ a: [{ "#text": "1" }], ":@": { "@_k": "v" } }])).toBe(`<a k="v">1</a>`);
  });

  it("writes empty text nodes as nothing", () => {
    expect(serializeXml([el("a", {}, [text("")])])).toBe("<a></a>");
  });
});

import type { XmlDocument } from "../types.js";
import { createElement as el, createText as text } from "./nodes.js";

/** `parse(xml)` must deep-equal `expected`. */
export interface ParseConformanceCase {
  readonly kind: "parse";
  readonly name: string;
  readonly xml: string;
  readonly expected: XmlDocument;
}

/** `parse(xml)` must throw {@link XmlParseError}. */
export interface RejectConformanceCase {
  readonly kind: "reject";
  readonly name: string;
  readonly xml: string;
}

/** `parse(serialize(document))` must deep-equal `document`. */
export interface RoundtripConformanceCase {
  readonly kind: "roundtrip";
  readonly name: string;
  readonly document: XmlDocument;
}

/**
 * One case of {@link conformanceCases}, told apart by `kind`: a document to
 * parse, malformed input to reject, or a tree to serialize and parse back.
 */
export type ConformanceCase =
  | ParseConformanceCase
  | RejectConformanceCase
  | RoundtripConformanceCase;

/**
 * Behaviour every {@link XmlAdapter} must exhibit. Adapter packages run these
 * in their test suites; third-party adapters can do the same.
 */
export const conformanceCases: readonly ConformanceCase[] = [
  { kind: "parse", name: "empty element", xml: "<a/>", expected: [el("a")] },
  { kind: "parse", name: "open/close pair without content", xml: "<a></a>", expected: [el("a")] },
  {
    kind: "parse",
    name: "attributes in document order with entities decoded",
    xml: `<a z="1 &amp; 2" b="&lt;&quot;&apos;&gt;" m="&#65;"/>`,
    expected: [el("a", { z: "1 & 2", b: `<"'>`, m: "A" })],
  },
  {
    kind: "parse",
    name: "nested elements and text",
    xml: "<a>hi<b>there</b></a>",
    expected: [el("a", {}, [text("hi"), el("b", {}, [text("there")])])],
  },
  {
    kind: "parse",
    name: "whitespace text is preserved",
    xml: "<a> <b/>\n\t</a>",
    expected: [el("a", {}, [text(" "), el("b"), text("\n\t")])],
  },
  {
    kind: "parse",
    name: "entity and character references in text",
    xml: "<a>&lt;&gt;&amp;&apos;&quot;&#65;&#x42;</a>",
    expected: [el("a", {}, [text(`<>&'"AB`)])],
  },
  {
    kind: "parse",
    name: "escaped entity references are decoded only once",
    xml: `<a b="&amp;lt;">&amp;amp;&amp;#65;</a>`,
    expected: [el("a", { b: "&lt;" }, [text("&amp;&#65;")])],
  },
  {
    kind: "parse",
    name: "CDATA becomes text merged with neighbours",
    xml: "<a>x<![CDATA[<y & z>]]>w</a>",
    expected: [el("a", {}, [text("x<y & z>w")])],
  },
  {
    kind: "parse",
    name: "declaration, comments and processing instructions are dropped",
    xml: `<?xml version="1.0"?>\n<!-- head --><a>x<!-- mid -->y<?pi data?></a><!-- tail -->`,
    expected: [el("a", {}, [text("xy")])],
  },
  {
    kind: "parse",
    name: "qualified names and namespace declarations are kept verbatim",
    xml: `<p:a xmlns:p="urn:p" p:b="1"><p:c/></p:a>`,
    expected: [el("p:a", { "xmlns:p": "urn:p", "p:b": "1" }, [el("p:c")])],
  },
  { kind: "reject", name: "empty input", xml: "" },
  { kind: "reject", name: "text without a root element", xml: "hello" },
  { kind: "reject", name: "unclosed element", xml: "<a><b></a>" },
  { kind: "reject", name: "mismatched closing tag", xml: "<a></b>" },
  { kind: "reject", name: "multiple root elements", xml: "<a/><b/>" },
  {
    kind: "roundtrip",
    name: "special characters in text and attributes",
    document: [el("a", { q: `"'<>&` }, [text(`<&>"' ]]>`)])],
  },
  {
    kind: "roundtrip",
    name: "nested elements with mixed content and whitespace",
    document: [
      el("root", { id: "1" }, [
        text("\n  "),
        el("child", {}, [text("one")]),
        text(" between "),
        el("empty"),
        el("child", { n: "2" }, [el("grandchild", {}, [text("two")])]),
        text("\n"),
      ]),
    ],
  },
  {
    kind: "roundtrip",
    name: "line breaks and tabs in attribute values and text",
    document: [el("a", { v: "one\ntwo\tthree\r\nfour" }, [text("x\r\ny\rz\n")])],
  },
  {
    kind: "roundtrip",
    name: "non-ASCII text",
    document: [el("a", { v: "é😀" }, [text("ünïcødé 😀")])],
  },
  {
    kind: "roundtrip",
    name: "qualified names",
    document: [el("p:a", { "xmlns:p": "urn:p", "p:b": "x" }, [el("p:c")])],
  },
];

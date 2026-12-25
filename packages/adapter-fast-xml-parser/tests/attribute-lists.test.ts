/** Declarations of attributes in a DOCTYPE, of which fast-xml-validator reads only the simplest. */

import { describe, expect, it } from "vitest";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { saxAdapter } from "@xmlez/adapter-sax";

import { errorOf, growth, textOf } from "./read.js";

const documentWith = (declarations: string): string => `<!DOCTYPE a [${declarations}]><a>1</a>`;

const WELL_FORMED: readonly (readonly [string, string])[] = [
  ["two attributes", "<!ATTLIST a b CDATA #IMPLIED c CDATA #REQUIRED>"],
  ["a list of values", '<!ATTLIST a b (x|y) "x">'],
  ["a list with white space", "<!ATTLIST a b ( x | y\n|\tz ) 'x'>"],
  ["a list of one value", "<!ATTLIST a b (x) #IMPLIED>"],
  ["values that are no names", '<!ATTLIST a b (0 | 1 | -x | .y) "0">'],
  ["white space before the end", "<!ATTLIST a b CDATA #IMPLIED >"],
  ["no attributes", "<!ATTLIST a>"],
  ["no attributes and white space", "<!ATTLIST a\n>"],
  ["several lines", '<!ATTLIST a\n  b CDATA #IMPLIED\r\n  c (x|y) "x"\n\td ID #REQUIRED\n>'],
  ["#FIXED", "<!ATTLIST a b CDATA #FIXED \"1\" c NMTOKEN #FIXED '2'>"],
  ["NOTATION", '<!NOTATION n SYSTEM "n"><!ATTLIST a b NOTATION (n|m) #IMPLIED c CDATA "">'],
  ["> in a default", '<!ATTLIST a b CDATA ">" c CDATA "]>" d CDATA \']>\'>'],
  ["quotes in a default", `<!ATTLIST a b CDATA "it's" c CDATA '"'>`],
  [
    "every type",
    "<!ATTLIST a b CDATA #IMPLIED c ID #IMPLIED d IDREF #IMPLIED e IDREFS #IMPLIED f ENTITY #IMPLIED g ENTITIES #IMPLIED h NMTOKEN #IMPLIED i NMTOKENS #IMPLIED>",
  ],
  ["names in other scripts", "<!ATTLIST p:é·1 xmlns:p CDATA #IMPLIED 名 (值|𐀀) #IMPLIED>"],
  ["two declarations", '<!ATTLIST a b (x|y) "x"><!ATTLIST a c CDATA #IMPLIED d CDATA "]>">'],
];

describe("a well-formed declaration of attributes is read", () => {
  it.each(WELL_FORMED)("%s", (_name, declaration) => {
    for (const other of ["", '<!ENTITY % p "x">', "<!ELEMENT a ANY>", "<!-- <!ATTLIST -->"]) {
      for (const xml of [documentWith(declaration + other), documentWith(other + declaration)]) {
        expect(textOf(xml)).toBe("1");
        expect(saxAdapter.parse(xml)).toEqual(fastXmlParserAdapter.parse(xml));
      }
    }
  });

  it("without its defaults", () => {
    expect(fastXmlParserAdapter.parse('<!DOCTYPE a [<!ATTLIST a b (x|y) "x">]><a/>')).toEqual([
      { a: [] },
    ]);
  });
});

describe("a malformed declaration of attributes stays an error", () => {
  it.each([
    ["< in a default", '<!ATTLIST a b CDATA "<" c CDATA #IMPLIED>'],
    ["an unknown type", "<!ATTLIST a b TEXT #IMPLIED c CDATA #IMPLIED>"],
    ["no default", "<!ATTLIST a b CDATA c CDATA #IMPLIED>"],
    ["an unknown default", "<!ATTLIST a b (x|y) #OPTIONAL>"],
    ["#FIXED without a value", "<!ATTLIST a b (x|y) #FIXED>"],
    ["no white space between two attributes", '<!ATTLIST a b CDATA "x"c CDATA #IMPLIED>'],
    ["no white space before a list", "<!ATTLIST a b(x|y) #IMPLIED>"],
    ["no white space after a list", '<!ATTLIST a b (x|y)"x">'],
    ["a name that starts with a digit", "<!ATTLIST a b CDATA #IMPLIED 1c CDATA #IMPLIED>"],
    ["a number in NOTATION", "<!ATTLIST a b NOTATION (1) #IMPLIED>"],
    ["an empty list", "<!ATTLIST a b () #IMPLIED>"],
    ["an empty value in a list", "<!ATTLIST a b (x||y) #IMPLIED>"],
    ["commas in a list", "<!ATTLIST a b (x,y) #IMPLIED>"],
    ["U+00A0 between two attributes", "<!ATTLIST a b CDATA #IMPLIED\u00A0c CDATA #IMPLIED>"],
    ["a form feed between two attributes", "<!ATTLIST a b CDATA #IMPLIED\fc CDATA #IMPLIED>"],
    ["no name", "<!ATTLIST>"],
    ["no end", "<!ATTLIST a b (x|y) #IMPLIED"],
  ])("%s", (_name, declaration) => {
    expect(errorOf(documentWith(declaration))).not.toBe("");
    expect(errorOf(documentWith(`<!ATTLIST a z (x|y) "x">${declaration}`))).not.toBe("");
  });

  it.each([
    ["<!ELEMENT>", "<!ELEMENT a ANY <!ATTLIST a>>"],
    ["<!ATTLIST>", "<!ATTLIST a b CDATA <!ATTLIST a> 'x'>"],
    ["<!ENTITY>", '<!ENTITY e <!ATTLIST a b (x|y) "x"> "1">'],
    ["<!NOTATION>", '<!NOTATION n <!ATTLIST a b (x|y) "x"> SYSTEM "n">'],
    ["<!ELEMENT>, after a comment with >", "<!ELEMENT a ANY <!-- > --> <!ATTLIST a>>"],
    [
      "<!ELEMENT>, after an instruction with >",
      "<!ELEMENT a ANY <?p > ?> <!ATTLIST a b (x|y) 'x'>>",
    ],
    ["<!ATTLIST>, after a comment with >", "<!ATTLIST a <!-- > --> <!ATTLIST a>>"],
  ])("inside of %s", (_name, declaration) => {
    expect(errorOf(documentWith(declaration))).not.toBe("");
  });
});

describe("a malformed declaration of attributes is reported as what it is", () => {
  it.each([
    ["a comment with a quote", "<!ATTLIST a <!-- ' --> >", 'Invalid entity name "<!--"'],
    ["an instruction with a quote", "<!ATTLIST a <?p ' ?> >", 'Invalid entity name "<?p"'],
    ["a list that does not end", "<!ATTLIST a b (x> <!-- ' -->", 'Invalid attribute type: "(x>"'],
  ])("%s", (_name, declaration, message) => {
    expect(errorOf(documentWith(declaration))).toContain(message);
  });
});

describe("what looks like a declaration of attributes", () => {
  it("in the value of an entity is kept", () => {
    const value = "<!ATTLIST a b (x|y) 'x'>";
    expect(textOf(`<!DOCTYPE a [<!ENTITY e "${value}">]><a>&e;</a>`)).toBe(value);
  });

  it("in a comment does not matter", () => {
    expect(textOf(documentWith("<!-- <!ATTLIST a b (x> -->"))).toBe("1");
    expect(textOf(documentWith('<!ATTLIST a b (x|y) "x"><!-- <!ATTLIST a b (x> -->'))).toBe("1");
  });

  it("in CDATA is read as written", () => {
    const text = '<!ATTLIST a b (x|y) "x">';
    expect(textOf(`<a><![CDATA[${text}]]></a>`)).toBe(text);
  });
});

describe("%p; in the default of an attribute", () => {
  const list = '<!ATTLIST a b CDATA "%p;" c (x|y) "x">';

  it("is text when the DOCTYPE does not declare p", () => {
    expect(textOf(documentWith(list))).toBe("1");
  });

  it("is an error when it does, though it is well-formed", () => {
    expect(errorOf(documentWith(`<!ENTITY % p "x">${list}`))).not.toBe("");
  });
});

it("keeps the position of a later error", () => {
  const list = '<!ATTLIST a\n b (x|y) "x"\n c CDATA "]>"\n>';
  expect(errorOf(`<!DOCTYPE a [${list}]>\n<a></b>`)).toContain("(line 5, column 4)");
  expect(errorOf(`<!DOCTYPE a [${list}]><a></b>`)).toContain("(line 4, column 7)");
});

/** Documents of a size that grows with `k`, each a way to make a careless search slow. */
const HOSTILE: Readonly<Record<string, (k: number) => string>> = {
  "many attributes": (k) => documentWith(`<!ATTLIST a ${"b CDATA #IMPLIED ".repeat(1500 * k)}>`),
  "many attributes and a mistake": (k) =>
    documentWith(`<!ATTLIST a ${"b CDATA #IMPLIED ".repeat(1500 * k)}!>`),
  "a long list": (k) => documentWith(`<!ATTLIST a b (x${"|x".repeat(5000 * k)}) #IMPLIED>`),
  "a long list without an end": (k) => documentWith(`<!ATTLIST a b (x${" | x".repeat(3000 * k)}`),
  "much white space": (k) => documentWith(`<!ATTLIST a${" ".repeat(10_000 * k)}!>`),
  "many lists that do not end": (k) => documentWith("<!ATTLIST a b (x|y) ".repeat(1000 * k)),
  "many lists in a list": (k) =>
    documentWith(`<!ATTLIST a b CDATA ${"<!ATTLIST a ".repeat(1000 * k)}'x'>`),
  "many elements that do not end": (k) => documentWith("<!ELEMENT a ".repeat(1000 * k)),
  "many elements with a comment that does not end": (k) =>
    documentWith("<!ELEMENT a <!-- ".repeat(1000 * k)),
  "many elements with an instruction that does not end": (k) =>
    documentWith("<!ELEMENT a <?p ".repeat(1000 * k)),
  "many elements with a comment": (k) => documentWith("<!ELEMENT a <!-- > --> ".repeat(1000 * k)),
  "many elements and quotes that do not end": (k) =>
    documentWith(`${"<!ELEMENT a ' ".repeat(1000 * k)}"`),
};

describe("the time for hostile declarations grows linearly", () => {
  it.each(Object.entries(HOSTILE))("%s", (_name, document) => {
    expect(growth(document)).toBeLessThan(100);
  });
});

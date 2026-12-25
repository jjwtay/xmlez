import { describe, expect, expectTypeOf, it } from "vitest";

import { XmlParseError, conformanceCases, getChildren, type XmlAdapter } from "@xmlez/adapter";
import { createSaxAdapter, saxAdapter } from "@xmlez/adapter-sax";

/** The text of the root element of `xml`. */
function textOf(xml: string): unknown {
  const [root] = saxAdapter.parse(xml);
  return root["a"];
}

/** The attribute `b` of the root element of `xml`. */
function attributeOf(xml: string): string | undefined {
  return saxAdapter.parse(xml)[0][":@"]?.["@_b"];
}

/** What `parse` throws for `xml`. */
function errorOf(xml: string): XmlParseError {
  try {
    saxAdapter.parse(xml);
  } catch (error) {
    if (error instanceof XmlParseError) return error;
    throw error;
  }
  throw new Error(`Read without an error: ${xml.slice(0, 100)}`);
}

const subset = (declarations: string): string => `<!DOCTYPE a [${declarations}]>`;

describe("saxAdapter conformance", () => {
  for (const testCase of conformanceCases) {
    it(`${testCase.kind}: ${testCase.name}`, () => {
      switch (testCase.kind) {
        case "parse":
          expect(saxAdapter.parse(testCase.xml)).toEqual(testCase.expected);
          break;
        case "reject":
          expect(() => saxAdapter.parse(testCase.xml)).toThrow(XmlParseError);
          break;
        case "roundtrip":
          expect(saxAdapter.parse(saxAdapter.serialize(testCase.document))).toEqual(
            testCase.document,
          );
          break;
      }
    });
  }
});

describe("createSaxAdapter", () => {
  it("is an XmlAdapter", () => {
    expectTypeOf(createSaxAdapter).parameters.toEqualTypeOf<[]>();
    expectTypeOf(createSaxAdapter).returns.toEqualTypeOf<XmlAdapter>();
    expectTypeOf(saxAdapter).toEqualTypeOf<XmlAdapter>();
    expect(createSaxAdapter().parse("<a/>")).toEqual([{ a: [] }]);
  });
});

describe("documents that are not well-formed", () => {
  it.each([
    ["< in an attribute value", '<a b="<"/>'],
    ["< in an attribute value after &lt;", '<a b="&lt;" c="<"/>'],
    ["]]> in text", "<a>x]]>y</a>"],
    ["a control character in text", "<a>\u0001</a>"],
    ["a control character in a comment", "<a><!--\u0001--></a>"],
    ["U+FFFE", "<a>\uFFFE</a>"],
    ["a reference to a control character", "<a>&#1;</a>"],
    ["a reference to U+0000", "<a>&#0;</a>"],
    ["a reference to half of a surrogate pair", "<a>&#xD800;</a>"],
    ["a reference past Unicode", "<a>&#x110000;</a>"],
    ["white space after <", "< a/>"],
    ["white space after </", "<a></ a>"],
    ["white space in the start of a comment", "< !-- x --><a/>"],
    ["&AMP;", "<a>&AMP;</a>"],
    ["&AMP; in an attribute value", '<a b="&AMP;"/>'],
    ["&#X41;", "<a>&#X41;</a>"],
    ["&foo;", "<a>&foo;</a>"],
    ["&nbsp;", "<a>&nbsp;</a>"],
    ["a name of Object.prototype as an entity", "<a>&constructor;</a>"],
    ["a bare &", "<a>x & y</a>"],
    ["<![cdata[", "<a><![cdata[x]]></a>"],
    ["<!doctype", "<!doctype a><a/>"],
    ["a declaration outside of a DOCTYPE", "<a><!FOO></a>"],
    ["-- in a comment", "<a><!-- a -- b --></a>"],
    ["an instruction with an invalid name", "<a><?1 ?></a>"],
    ["a declaration that is not at the start", ' <?xml version="1.0"?><a/>'],
    ["an attribute that the declaration does not have", '<?xml type="1.0"?><a/>'],
    ["unusual white space in the declaration", '<?xml\u00A0version="1.0"?><a/>'],
    ["a DOCTYPE whose [ is not closed", "<!DOCTYPE a [ <a/>"],
    ["two DOCTYPEs", "<!DOCTYPE a><!DOCTYPE a><a/>"],
    ["an empty document", ""],
    ["only a comment", "<!-- a -->"],
    ["two root elements", "<a/><b/>"],
    ["text after the root element", "<a/>x"],
    ["an attribute twice", '<a b="1" b="2"/>'],
    ["an attribute without quotes", "<a b=1/>"],
  ])("rejects %s", (_name, xml) => {
    expect(() => saxAdapter.parse(xml)).toThrow(XmlParseError);
  });

  it("allows the same characters where XML does", () => {
    expect(textOf("<a><![CDATA[&AMP; &#X41; < a> </ b> &foo;]]></a>")).toEqual([
      { "#text": "&AMP; &#X41; < a> </ b> &foo;" },
    ]);
    expect(textOf("<a>x<!-- &AMP; < a> ]]> <![cdata[ -->y</a>")).toEqual([{ "#text": "xy" }]);
    expect(textOf("<a>x]]&gt;y &lt; a&gt; &lt;/ b></a>")).toEqual([
      { "#text": "x]]>y < a> </ b>" },
    ]);
    expect(attributeOf('<a b="&lt; ]]> > &#x3C;"/>')).toBe("< ]]> > <");
    expect(textOf("<!-- <!DOCTYPE x [ --><a/>")).toEqual([]);
    expect(textOf("<!-- <!DOCTYPE x [ --><!DOCTYPE a><a>]]&gt;</a>")).toEqual([{ "#text": "]]>" }]);
  });
});

describe("errors", () => {
  it.each([
    ["<gpx><wpt></gpx>", "Expected the end tag </wpt>, found </gpx> (line 1, column 16)"],
    ["<a></a></b>", "Unexpected end tag </b> (line 1, column 11)"],
    ["<a><b></b>", "Element <a> is not closed (line 1, column 10)"],
    ["<a>\n&foo;</a>", "Unknown entity &foo; (line 2, column 5)"],
    ["<a>\n x]]></a>", '"]]>" in text (line 2, column 3)'],
    ['<a\n b="<"/>', 'Unescaped "<" in an attribute value (line 2, column 5)'],
    ["<a>\n\u0001</a>", "Character not allowed: U+0001 (line 2, column 1)"],
    ["<a>\n&AMP;</a>", "Unknown entity &AMP; (line 2, column 1)"],
    ["", "Empty document (line 1, column 1)"],
  ])("names what is wrong in %j", (xml, message) => {
    expect(errorOf(xml).message).toBe(message);
  });

  it.each([
    ["\\n", "\n"],
    ["\\r\\n", "\r\n"],
    ["\\r", "\r"],
  ])("counts lines that end with %s", (_name, end) => {
    const prolog = `<?xml version="1.0"?>${end}<!DOCTYPE a [${end}<!ENTITY e "x">${end}]>${end}`;
    expect(errorOf(`${prolog}<a>${end}  </b>`).message).toMatch(/ \(line 6, column 6\)$/);
    expect(errorOf(`${prolog}<a>${end}  &E;</a>`).message).toMatch(/ \(line 6, column \d\)$/);
    expect(errorOf(`${prolog}<a>${end}  ]]></a>`).message).toMatch(/ \(line 6, column 3\)$/);
  });

  it("counts the same with a byte order mark", () => {
    expect(errorOf("\uFEFF<a>\n</b>").message).toMatch(/ \(line 2, column 4\)$/);
  });

  it("keeps the error of sax as the cause", () => {
    expect(errorOf("<a></b>").cause).toBeInstanceOf(Error);
  });
});

describe("white space", () => {
  it("makes one space of each line break and tab in an attribute value", () => {
    expect(attributeOf('<a b="1\n2\t3\r4\r\n5"/>')).toBe("1 2 3 4 5");
  });

  it("keeps line breaks and tabs that are references, also when written and read again", () => {
    const document = saxAdapter.parse('<a b="1&#10;2&#9;3&#13;4"/>');
    expect(document).toEqual([{ a: [], ":@": { "@_b": "1\n2\t3\r4" } }]);
    expect(saxAdapter.parse(saxAdapter.serialize(document))).toEqual(document);
  });

  it("reads each line break in text and CDATA as \\n", () => {
    expect(textOf("<a>1\r\n2\r3<![CDATA[\r\n4\r5]]>\r\n</a>")).toEqual([
      { "#text": "1\n2\n3\n4\n5\n" },
    ]);
  });
});

describe("names", () => {
  it("reads prefixes that are not declared, and names with colons", () => {
    expect(saxAdapter.parse("<x:a:b><:c/></x:a:b>")).toEqual([{ "x:a:b": [{ ":c": [] }] }]);
  });

  it("reads names of Object.prototype", () => {
    const [root] = saxAdapter.parse(
      '<__proto__ __proto__="1" toString="2"><constructor/><prototype/></__proto__>',
    );
    expect(Object.keys(root)).toEqual(["__proto__", ":@"]);
    expect(getChildren(root).map((child) => Object.keys(child))).toEqual([
      ["constructor"],
      ["prototype"],
    ]);
    expect(root[":@"]).toEqual({ "@___proto__": "1", "@_toString": "2" });
  });

  it("reads a document that starts with an instruction whose name begins with xml", () => {
    expect(textOf('<?xml-stylesheet type="text/xsl" href="a.xsl"?><a/>')).toEqual([]);
    expect(textOf("<?xml-model\nhref='a'?>\n<a/>")).toEqual([]);
  });
});

describe("processing instructions", () => {
  it.each(["<?p it's?>", '<?p "?>', "<?p\nit's?>", "<?p\r'?>", "<?p a > b?>"])(
    "drops %j, and nothing after it",
    (instruction) => {
      const xml = `${instruction}<a>1${instruction}2${instruction}</a>${instruction}`;
      expect(textOf(xml)).toEqual([{ "#text": "12" }]);
    },
  );
});

describe("a DOCTYPE", () => {
  it("is read without fetching the DTD, as WMS 1.1.1 has it", () => {
    const system = '<!DOCTYPE a SYSTEM "http://schemas.opengis.net/wms/1.1.1/a.dtd">';
    expect(textOf(`${system}<a>1</a>`)).toEqual([{ "#text": "1" }]);
    const internal = `<!DOCTYPE a SYSTEM "http://schemas.opengis.net/wms/1.1.1/a.dtd" [
      <!ELEMENT VendorSpecificCapabilities EMPTY> <!-- it's > ]> -->
      <!ATTLIST a c CDATA #FIXED "1">
    ]>`;
    expect(textOf(`${internal}\n<a>1</a>`)).toEqual([{ "#text": "1" }]);
  });

  it("declares entities, also ones that use others", () => {
    const xml = `${subset("<!ENTITY co \"A&amp;B\"><!ENTITY all '&co; &#x26;amp; &lt;'>")}<a b="&co;">&all;</a>`;
    expect(attributeOf(xml)).toBe("A&B");
    expect(textOf(xml)).toEqual([{ "#text": "A&B & <" }]);
  });

  it("takes the first declaration of an entity, and none of a comment", () => {
    const xml = subset('<!-- <!ENTITY e "0"> --><!ENTITY e "1"><!ENTITY e "2">');
    expect(textOf(`${xml}<a>&e;</a>`)).toEqual([{ "#text": "1" }]);
  });

  it("does not keep entities for the next document", () => {
    expect(textOf(`${subset('<!ENTITY e "1">')}<a>&e;</a>`)).toEqual([{ "#text": "1" }]);
    expect(errorOf("<a>&e;</a>").message).toMatch(/^Unknown entity &e;/);
  });

  it.each([
    ["in capitals", '<!ENTITY co "x">', "&CO;"],
    ["with a capital", '<!ENTITY co "x">', "&Co;"],
    ["with a capital outside of ASCII", '<!ENTITY é "x">', "&É;"],
    ["in Greek capitals", '<!ENTITY ω "x">', "&Ω;"],
    ["empty", '<!ENTITY co "">', "&co;"],
    ["with elements", '<!ENTITY co "<b/>">', "&co;"],
    ["external", '<!ENTITY co SYSTEM "f">', "&co;"],
    ["external and declared again", '<!ENTITY co SYSTEM "f"><!ENTITY co "x">', "&co;"],
    ["that uses an external one", '<!ENTITY co "x&d;"><!ENTITY d SYSTEM "f">', "&co;"],
    ["external, with one in small letters", '<!ENTITY CO SYSTEM "f"><!ENTITY co "x">', "&CO;"],
    ["that refers to itself", '<!ENTITY co "&d;"><!ENTITY d "&co;">', "&co;"],
  ])("rejects a reference to an entity %s, in text and in attributes", (_name, entity, ref) => {
    expect(() => saxAdapter.parse(`${subset(entity)}<a>${ref}</a>`)).toThrow(XmlParseError);
    expect(() => saxAdapter.parse(`${subset(entity)}<a b="${ref}"/>`)).toThrow(XmlParseError);
  });

  it.each(["&#1;", "&#0;", "&#xD800;", "&#x110000;"])(
    "rejects an entity with %s, which XML does not allow",
    (reference) => {
      const xml = `\n${subset(`<!ENTITY e "${reference}">`)}<a/>`;
      expect(errorOf(xml).message).toBe(`Character not allowed: ${reference} (line 2, column 1)`);
    },
  );

  it("reads entities with names of Object.prototype", () => {
    const xml = subset('<!ENTITY __proto__ "x"><!ENTITY constructor "y">');
    expect(textOf(`${xml}<a>&__proto__;&constructor;</a>`)).toEqual([{ "#text": "xy" }]);
  });

  it("takes no declaration from the value of an attribute or of another entity", () => {
    const attribute = subset(`<!ATTLIST a b CDATA "<!ENTITY e 'x'>">`);
    expect(errorOf(`${attribute}<a>&e;</a>`).message).toMatch(/^Unknown entity &e;/);
    const entity = subset(`<!ENTITY d "<!ENTITY e 'x'>">`);
    expect(errorOf(`${entity}<a>&e;</a>`).message).toMatch(/^Unknown entity &e;/);
  });

  it("reads external and parameter entities that are declared, and ignores them", () => {
    const xml = subset('<!ENTITY e SYSTEM "f"><!ENTITY % p "x">%p;<!ENTITY ok "1">');
    expect(textOf(`${xml}<a>&ok;</a>`)).toEqual([{ "#text": "1" }]);
  });
});

describe("writing", () => {
  it("keeps ' in an attribute value as it is, and reads it back", () => {
    const document = saxAdapter.parse('<a b="it&apos;s &quot;&amp;&lt;"/>');
    const xml = saxAdapter.serialize(document);
    expect(xml).toContain("it's");
    expect(saxAdapter.parse(xml)).toEqual(document);
  });
});

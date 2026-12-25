/** The DOCTYPE, which fast-xml-parser and fast-xml-validator do not read all of. */

import { describe, expect, it } from "vitest";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

import { errorOf, growth, textOf } from "./read.js";

const PARAMETER = '<!ENTITY % p "x">';
const FIXED = '<!ATTLIST a f CDATA #FIXED "1">';
const subset = (declarations: string): string => `<!DOCTYPE a [${declarations}]>`;

describe("a DOCTYPE that is not one", () => {
  const quoted = subset(PARAMETER + FIXED);

  it("in CDATA is read as written", () => {
    expect(textOf(`<a><![CDATA[${quoted}]]></a>`)).toBe(quoted);
    expect(textOf(`${subset(PARAMETER)}<a><![CDATA[${quoted}]]></a>`)).toBe(quoted);
    expect(textOf(`<!DOCTYPE a><a><![CDATA[${quoted}]]></a>`)).toBe(quoted);
  });

  it("in an attribute value is read as written", () => {
    expect(fastXmlParserAdapter.parse(`<a b='${quoted}'/>`)).toEqual([
      { a: [], ":@": { "@_b": quoted } },
    ]);
  });

  it.each([
    ["with a subset", `<!-- ${subset(PARAMETER)} -->`],
    ["without an end", "<!-- <!DOCTYPE b [ -->"],
    ["without a subset", "<!-- <!DOCTYPE b -->"],
    ["in an instruction", "<?p <!DOCTYPE b [ ?>"],
  ])("in a comment before the DOCTYPE does not matter: %s", (_name, before) => {
    expect(textOf(`${before}${subset(PARAMETER + '<!ENTITY e "1">')}<a>&e;</a>`)).toBe("1");
    expect(textOf(`${before}<a>1</a>`)).toBe("1");
  });
});

describe("]> in a DOCTYPE with a parameter entity or #FIXED", () => {
  it.each([PARAMETER, FIXED, PARAMETER + FIXED])("%s", (declaration) => {
    for (const before of ["<!-- ]> -->", "<!-- it's -->", '<!ENTITY g "]>">', "<!ENTITY g ']>'>"]) {
      expect(textOf(`${subset(before + declaration)}<a>1</a>`)).toBe("1");
      expect(textOf(`${subset(declaration + before)}<a>1</a>`)).toBe("1");
    }
    expect(textOf(`${subset(`<!ENTITY e "]>">${declaration}`)}<a>&e;</a>`)).toBe("]>");
  });
});

describe("a reference to a parameter entity", () => {
  it.each([
    ["between the declarations", `${PARAMETER}%p;`],
    ["in the value of an entity", `${PARAMETER}<!ENTITY e "%p;">`],
    ["in the default of an attribute", `${PARAMETER}<!ATTLIST a b CDATA "%p;">`],
    ["to one that is not declared", `${PARAMETER}%q;`],
  ])("%s stays an error", (_name, declarations) => {
    expect(() => textOf(`${subset(declarations)}<a>1</a>`)).toThrow();
    expect(errorOf(`${subset(declarations)}<a>1</a>`)).not.toBe("");
  });

  it.each([
    ["a comment", `<!-- %p; -->${PARAMETER}`],
    ["the value of a parameter entity", `${PARAMETER}<!ENTITY % q "%p;">`],
  ])("in %s is not looked at", (_name, declarations) => {
    expect(textOf(`${subset(declarations)}<a>1</a>`)).toBe("1");
  });
});

describe("what is before the DOCTYPE", () => {
  it.each([
    ["a byte order mark", "\uFEFF"],
    ["an XML declaration", '<?xml version="1.0"?>\n'],
    ["both", '\uFEFF<?xml version="1.0"?>'],
    ["a comment and an instruction", "<!-- c --><?p x?>\n"],
  ])("%s", (_name, before) => {
    const declarations = `${PARAMETER}${FIXED}<!ENTITY e "1">`;
    expect(textOf(`${before}${subset(declarations)}<a>&e;</a>`)).toBe("1");
  });
});

it("keeps #FIXED and declarations in the value of an entity", () => {
  expect(textOf(`${subset('<!ENTITY e "#FIXED x">')}<a>&e;</a>`)).toBe("#FIXED x");
  expect(textOf(`${subset(`${FIXED}<!ENTITY e "#FIXED x">`)}<a>&e;</a>`)).toBe("#FIXED x");
});

describe("> in the default of an attribute", () => {
  it.each([
    ["]> in double quotes", '<!ATTLIST a d CDATA "]>">'],
    ["]> in single quotes", "<!ATTLIST a d CDATA ']>'>"],
    ["> in double quotes", '<!ATTLIST a d CDATA ">">'],
    ["> in single quotes", "<!ATTLIST a d CDATA '>'>"],
    ["two of them", '<!ATTLIST a d CDATA ">"><!ATTLIST a e CDATA "]>">'],
    ["#FIXED", '<!ATTLIST a d CDATA #FIXED "]>">'],
  ])("%s does not change the root element", (_name, attributes) => {
    for (const other of ["", PARAMETER, FIXED]) {
      const declarations = `${attributes}${other}<!ELEMENT a ANY><!ENTITY e "1">`;
      expect(textOf(`${subset(declarations)}<a>&e;</a>`)).toBe("1");
      expect(textOf(`${subset(other + attributes)}<a>1</a>`)).toBe("1");
    }
  });

  it("stays an error with a <", () => {
    for (const other of ["", PARAMETER, FIXED]) {
      expect(errorOf(`${subset(`<!ATTLIST a d CDATA "<b>">${other}`)}<a>1</a>`)).not.toBe("");
    }
  });
});

it("never gives a declaration as the root element", () => {
  expect(errorOf('<!DOCTYPE a [<!ATTLIST a d CDATA x>y><!ENTITY g "x">]><a>1</a>')).not.toBe("");
  expect(errorOf('<!DOCTYPE a [<!ELEMENT a ">"><!ELEMENT b ANY>]><a>1</a>')).not.toBe("");
});

describe("the position of an error after the DOCTYPE", () => {
  it.each([
    ["on the same line", "", 1],
    ["on another line", "\n", 5],
  ])("%s", (_name, lineBreak, line) => {
    const attributes = '<!ATTLIST a d CDATA #FIXED "]>">';
    const declarations = [PARAMETER, attributes, '<!ENTITY e "]>">'].join(lineBreak);
    const before = `<!DOCTYPE a [${declarations}]>${lineBreak}`;
    const doctype = lineBreak === "" ? before : `${before}\n`;
    expect(errorOf(`${doctype}<a></b>`)).toContain(
      `(line ${line}, column ${lineBreak === "" ? doctype.length + 4 : 4})`,
    );
  });
});

describe("together with instructions", () => {
  it("reads instructions with quotes around a DOCTYPE with ]> in a value", () => {
    const declarations = `<!-- <?p ' -->${PARAMETER}<!ATTLIST a d CDATA "]>"><!ENTITY e "<?p '?>]>">`;
    expect(
      textOf(
        `<?xml-stylesheet\nhref='a'?><?p it's <!DOCTYPE b [?>${subset(declarations)}<?p it's?><a><?p "?>1<?p\n"?></a>`,
      ),
    ).toBe("1");
  });

  it("keeps the position of an error", () => {
    expect(errorOf(`<?p\nit's?>${subset(`${PARAMETER}\n${FIXED}`)}<?p\n'?><a></b>`)).toContain(
      "(line 4, column 7)",
    );
  });
});

/** Documents of a size that grows with `k`, each a way to make a careless search slow. */
const HOSTILE: Readonly<Record<string, (k: number) => string>> = {
  "many <!DOCTYPE in CDATA": (k) => `<a><![CDATA[${"<!DOCTYPE ".repeat(1500 * k)}]]></a>`,
  "many <!DOCTYPE [ in CDATA": (k) => `<a><![CDATA[${"<!DOCTYPE [".repeat(1500 * k)}]]></a>`,
  "many <!DOCTYPE [ in a comment": (k) => `<!--${"<!DOCTYPE [".repeat(1500 * k)}--><a/>`,
  "many <!DOCTYPE [ at the start": (k) => "<!DOCTYPE [".repeat(1500 * k),
  "a DOCTYPE that does not end": (k) => `<!DOCTYPE a [${"] ".repeat(5000 * k)}`,
  "many <!ENTITY %": (k) => subset("<!ENTITY % ".repeat(700 * k)),
  "many <!ENTITY % and a quote": (k) => subset(`${"<!ENTITY % ".repeat(700 * k)}'`),
  "many <!-- in the value of an entity": (k) =>
    subset(`${PARAMETER}<!ENTITY e "${"<!--".repeat(2500 * k)}">`),
  "many <? in the value of an entity": (k) =>
    subset(`${PARAMETER}<!ENTITY e "${"<?".repeat(5000 * k)}">`),
  "many <!ATTLIST": (k) => subset("<!ATTLIST a ".repeat(1000 * k)),
  "an <!ATTLIST with many values": (k) => subset(`<!ATTLIST a ${'">" '.repeat(3000 * k)}>`),
};

describe("the time for hostile documents grows linearly", () => {
  it.each(Object.entries(HOSTILE))("%s", (_name, document) => {
    expect(growth((k) => `${document(k)}<a/>`)).toBeLessThan(100);
  });
});

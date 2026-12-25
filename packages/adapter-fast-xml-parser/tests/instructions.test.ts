/** Processing instructions, which fast-xml-parser and fast-xml-validator do not read all of. */

import { describe, expect, it } from "vitest";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

import { errorOf, growth, textOf } from "./read.js";

const DECLARATION = '<?xml version="1.0"?>';
const STYLESHEET = '<?xml-stylesheet type="text/xsl" href="a.xsl"?>';
const MODEL = '<?xml-model href="a.rng"?>';

describe("instructions at the start", () => {
  it.each([
    ["xml-stylesheet", STYLESHEET],
    ["xml-model", MODEL],
    ["two of them", STYLESHEET + MODEL],
    ["after a byte order mark", `\uFEFF${STYLESHEET}`],
    ["after a declaration", DECLARATION + STYLESHEET + MODEL],
    ["with a > in it", '<?xml-stylesheet title="a>b"?>'],
    ["without anything after the name", "<?xmlfoo?>"],
  ])("%s", (_name, start) => {
    expect(textOf(`${start}<a>1</a>`)).toBe("1");
    expect(textOf(`${start}\n<a>1</a>`)).toBe("1");
  });
});

describe.each([
  ["a space", " "],
  ["a tab", "\t"],
  ["\\n", "\n"],
  ["\\r\\n", "\r\n"],
  ["a lone \\r", "\r"],
])("%s after the name", (_name, space) => {
  it.each(["xml-stylesheet", "p"])("of %s", (name) => {
    for (const instruction of [`<?${name}${space}x="1"?>`, `<?${name}${space}?>`]) {
      expect(textOf(`${instruction}<a>1</a>`)).toBe("1");
      expect(textOf(`${DECLARATION}${instruction}<a>1</a>`)).toBe("1");
      expect(textOf(`<a>1${instruction}2</a>`)).toBe("12");
      expect(textOf(`<a>1</a>${instruction}`)).toBe("1");
    }
  });

  it.each(["'", '"'])("with a %s in two instructions, which loses nothing", (quote) => {
    const instruction = `<?p${space}it${quote}s?>`;
    expect(
      fastXmlParserAdapter.parse(
        `<g>${instruction}<w a="1"/>${instruction}<w a="2"/>${instruction}</g>`,
      ),
    ).toEqual([
      {
        g: [
          { w: [], ":@": { "@_a": "1" } },
          { w: [], ":@": { "@_a": "2" } },
        ],
      },
    ]);
    expect(textOf(`${instruction}<a>1</a>`)).toBe("1");
  });
});

describe("the position of an error after an instruction", () => {
  it.each([
    ["on the same line", `${STYLESHEET}<a></b>`, STYLESHEET.length + 4, 1],
    ["on another line", `${STYLESHEET}\n<a>\n</b>`, 1, 3],
    ["after a line break in it", "<?p\nit's?><a></b>", 10, 2],
    ["after nothing but a line break in it", "<?p\n?><a></b>", 6, 2],
    ["after more line breaks in it", "<?p a\n\nb?>\n<a></b>", 4, 4],
    ["after a one-letter name and a tab", "<?p\tx?><a></b>", 11, 1],
  ])("%s", (_name, xml, column, line) => {
    expect(errorOf(xml)).toMatch(/closing tag/i);
    expect(errorOf(xml)).toContain(`(line ${line}, column ${column})`);
  });
});

describe("what is an error stays one", () => {
  it.each([
    ["an attribute that a declaration does not have", '<?xml type="1.0"?><a/>', "XML declaration"],
    [
      "a declaration after an instruction",
      `${STYLESHEET}${DECLARATION}<a/>`,
      "XML declaration allowed only at the start of the document",
    ],
    ["an invalid name", "<a><?1 x?></a>", '"1"'],
    ["another invalid name", "<?xml$?><a/>", ""],
    ["XML as a name", "<a><?XML x?></a>", "XML declaration allowed only at the start"],
    ["an instruction in a DOCTYPE", "<!DOCTYPE a [<?q y?>]><a/>", "Invalid DOCTYPE"],
    ["an instruction that does not end", "<a><?p x</a>", ""],
    ["an instruction that does not end, at the start", "<?xml-stylesheet <a/>", ""],
  ])("%s", (_name, xml, message) => {
    expect(errorOf(xml)).toContain(message);
  });
});

describe("the name of an instruction", () => {
  it.each(["\u00D7", "a\u00D7", "\u00B7a", "\u037E", "a\u2028", "\uD800", "-a", "1"])(
    "with a character that XML does not allow there is an error: %j",
    (name) => {
      expect(errorOf(`<a><?${name} x?></a>`)).toContain("is not a valid XML Name");
      expect(errorOf(`<a><?${name}?></a>`)).toContain("is not a valid XML Name");
    },
  );

  it.each(["\f", "\v", "\u00A0", "\u2028"])(
    "does not end at white space that XML does not have: %j",
    (space) => {
      expect(errorOf(`<a><?p${space}x?></a>`)).toContain("is not a valid XML Name");
    },
  );

  it.each(["\u00E9", "a\u00B7", "_", ":a", "a-1.b", "\u4E2D", "\u{10000}"])(
    "can have every character that XML allows: %j",
    (name) => {
      expect(textOf(`<a>1<?${name}\nit's?>2</a>`)).toBe("12");
    },
  );
});

describe("what is not an instruction stays as it is", () => {
  it.each([
    ["a declaration with a tab", '<?xml\tversion="1.0"?><a>1</a>', "1"],
    ["a declaration with a line break", '<?xml\nversion="1.0"?><a>1</a>', "1"],
    ["CDATA", "<a><?p?><![CDATA[<?p it's?>]]></a>", "<?p it's?>"],
    ["CDATA after one quote", "<a><?p it's?><![CDATA[it's <b>]]>1</a>", "it's <b>1"],
    ["a comment after one quote", "<a><?p it's?>1<!-- it's <b> -->2</a>", "12"],
    ["comments", "<a>1<!-- <? -->2<!-- ?> -->3<?p '?></a>", "123"],
    ["a DOCTYPE", "<!DOCTYPE a [<!-- it's <?p x?> -->]><a>1<?p '?></a>", "1"],
    ["text with quotes", "<a>it's > \" <?p '?>1</a>", "it's > \" 1"],
  ])("%s", (_name, xml, text) => {
    expect(textOf(xml)).toBe(text);
  });

  it.each(['<a x="&lt;?p it\'s?>" y="1"/>', '<a x="<?" y="?>"/>', '<a x="<?p it\'s?>" y="?>"/>'])(
    "an attribute value: %s",
    (xml) => {
      const [, value] = /x="([^"]*)"/.exec(xml) ?? [];
      const attributes = fastXmlParserAdapter.parse(`<?p '?>${xml}`)[0][":@"];
      expect(attributes?.["@_x"]).toBe(value?.replace("&lt;", "<"));
      expect(attributes).toHaveProperty("@_y");
    },
  );
});

/** Documents of a size that grows with `k`, each a way to make a careless search slow. */
const HOSTILE: Readonly<Record<string, (k: number) => string>> = {
  "many instructions": (k) => `<a>${"<?p it's?>".repeat(1000 * k)}</a>`,
  "many <?": (k) => `<a>${"<?".repeat(10_000 * k)}`,
  "many <? in CDATA": (k) => `<?p?><a><![CDATA[${"<?".repeat(10_000 * k)}]]></a>`,
  "a long instruction": (k) => `<?p ${"x'".repeat(10_000 * k)}?><a/>`,
  "a long name": (k) => `<?${"x".repeat(20_000 * k)}`,
  "tags that do not end": (k) => `<?p?>${'<a "'.repeat(5000 * k)}`,
  "comments that do not end": (k) => `<?p?>${"<!--".repeat(5000 * k)}`,
  "DOCTYPEs that do not end": (k) => `<?p?>${"<!DOCTYPE [".repeat(2000 * k)}`,
};

describe("the time for hostile documents grows linearly", () => {
  it.each(Object.entries(HOSTILE))("%s", (_name, document) => {
    expect(growth(document)).toBeLessThan(100);
  });
});

/** Limits, and documents that are made to be slow. */

import { describe, expect, it } from "vitest";

import { XmlParseError } from "@xmlez/adapter";
import { saxAdapter } from "@xmlez/adapter-sax";

const nested = (depth: number): string => "<a>".repeat(depth) + "</a>".repeat(depth);
const subset = (declarations: string, rest = "<a/>"): string =>
  `<!DOCTYPE a [${declarations}]>${rest}`;

/** A document with `count` references to an entity of 100 characters. */
const references = (count: number): string =>
  subset(`<!ENTITY e "${"x".repeat(100)}">`, `<a>${"&e;".repeat(count)}</a>`);

/** Entities `e1` to `e<length>`, of which each uses the next. */
const chain = (length: number): string =>
  Array.from({ length }, (_, i) =>
    i === length - 1 ? `<!ENTITY e${i + 1} "v">` : `<!ENTITY e${i + 1} "&e${i + 2};">`,
  ).join("");

describe("limits", () => {
  it("reads 102 nested elements, and no more", () => {
    expect(() => saxAdapter.parse(nested(102))).not.toThrow();
    expect(() => saxAdapter.parse(nested(103))).toThrow(XmlParseError);
    expect(() => saxAdapter.parse(nested(100_000))).toThrow(XmlParseError);
  });

  it("reads 100,000 characters from entities, and no more", () => {
    expect(saxAdapter.parse(references(1000))).toEqual([{ a: [{ "#text": "x".repeat(100_000) }] }]);
    expect(() => saxAdapter.parse(references(1001))).toThrow(
      /^Entities are too long \(line 1, column \d+\)$/,
    );
  });

  it("counts the text of all references together, in text and in attribute values", () => {
    const xml = `<a>${'<b c="&e;">&e;</b>'.repeat(501)}</a>`;
    const entity = `<!ENTITY e "${"x".repeat(100)}">`;
    expect(() => saxAdapter.parse(subset(entity, xml))).toThrow(/^Entities are too long/);
  });

  it("does not count references in comments, CDATA and instructions, which are not read", () => {
    const many = "&e;".repeat(1001);
    const xml = subset(
      `<!ENTITY e "${"x".repeat(100)}">`,
      `<a><!--${many}--><![CDATA[${many}]]><?p ${many}?>&e;</a>`,
    );
    expect(saxAdapter.parse(xml)).toEqual([{ a: [{ "#text": many + "x".repeat(100) }] }]);
  });

  it("makes no text of entities that are only declared", () => {
    const long = `<!ENTITY a "${"x".repeat(50_000)}">`;
    // All of their texts together have 1,000,000,000 characters.
    const users = Array.from({ length: 10_000 }, (_, i) => `<!ENTITY e${i} "&a;&a;">`).join("");
    expect(saxAdapter.parse(subset(long + users))).toEqual([{ a: [] }]);
  });

  it.each(["&e1;", "&e2;&e1;", "&e5;&e4;&e3;&e2;&e1;"])(
    "reads four entities that use each other, and no more, in any order: %s",
    (used) => {
      expect(() => saxAdapter.parse(subset(chain(5), `<a>${used}</a>`))).toThrow(
        /^Unknown entity &e1; /,
      );
      expect(saxAdapter.parse(subset(chain(4), "<a>&e4;&e3;&e2;&e1;</a>"))).toEqual([
        { a: [{ "#text": "vvvv" }] },
      ]);
    },
  );

  it("stops at entities that grow with each other", () => {
    const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const laughs = names.map(
      (name, i) => `<!ENTITY ${name} "${i === 0 ? "ha" : `&${names[i - 1]};`.repeat(10)}">`,
    );
    expect(() => saxAdapter.parse(subset(laughs.join(""), "<a>&h;</a>"))).toThrow(XmlParseError);
  });
});

/** Documents of a size that grows with `k`, each a way to make a careless parser slow. */
const HOSTILE: Readonly<Record<string, (k: number) => string>> = {
  "many ]]&gt;": (k) => `<a>${"]]&gt;".repeat(15_000 * k)}</a>`,
  "many CDATA sections": (k) => `<a>${"<![CDATA[&A;]]>".repeat(6000 * k)}</a>`,
  "many comments": (k) => `<a>${"<!---->".repeat(10_000 * k)}]]&gt;</a>`,
  "one tag with many attributes": (k) =>
    `<a ${Array.from({ length: 2500 * k }, (_, i) => `a${i}="&lt;"`).join(" ")}/>`,
  "a long name that is not closed": (k) => `<a ${"x".repeat(75_000 * k)}`,
  "a long reference": (k) => `<a><![CDATA[&${"a".repeat(75_000 * k)}]]></a>`,
  "many &": (k) => `<a><![CDATA[${"&".repeat(75_000 * k)}]]></a>`,
  "an ENTITY with many spaces": (k) => subset(`<!ENTITY${" ".repeat(25_000 * k)}>`),
  "many starts of ENTITY": (k) => subset(`${"<!ENTITY ".repeat(2500 * k)}>`),
  "an external ENTITY that does not end": (k) =>
    subset(`<!ENTITY a SYSTEM${' "x"'.repeat(12_000 * k)}`),
  "spaces after SYSTEM in an ENTITY that does not end": (k) =>
    subset(`<!ENTITY a SYSTEM${" ".repeat(5000 * k)}`),
  "spaces after the value of an ENTITY that does not end": (k) =>
    subset(`<!ENTITY a "x"${" ".repeat(5000 * k)}`),
  "many external ENTITY that do not end": (k) => subset("<!ENTITY a SYSTEM ".repeat(1200 * k)),
  "many external ENTITY with quotes that do not end": (k) =>
    subset("<!ENTITY a PUBLIC \"x\" 'y' ".repeat(800 * k)),
  "many ENTITY in a quoted value": (k) =>
    subset(`<!ATTLIST a b CDATA "${"<!ENTITY a SYSTEM ".repeat(1200 * k)}">`),
  "many quotes after ENTITY": (k) => subset("<!ENTITY a '\" ".repeat(1200 * k)),
  "entities that use empty ones many times": (k) =>
    subset(
      `<!ENTITY c ""><!ENTITY b "${"&c;".repeat(100 * k)}"><!ENTITY a "${"&b;".repeat(100 * k)}">`,
      "<a>&a;</a>",
    ),
  "a chain of entities": (k) =>
    subset(
      Array.from({ length: 1200 * k }, (_, i) => `<!ENTITY e${i} "&e${i + 1};">`).join(""),
      "<a>&e1;</a>",
    ),
  "many comments before a DOCTYPE that is not closed": (k) =>
    `${"<!-- x -->".repeat(10_000 * k)}<!DOCTYPE a [${"<!-- ".repeat(10_000 * k)}<a/>`,
  "many quotes in a DOCTYPE": (k) => subset("'\"'".repeat(12_000 * k), "<a>]]&gt;</a>"),
};

function read(xml: string): void {
  try {
    saxAdapter.parse(xml);
  } catch (error) {
    if (!(error instanceof XmlParseError)) throw error;
  }
}

/** The shortest of some runs, which other work on the computer disturbs least. */
function millisecondsFor(xml: string): number {
  let shortest = Infinity;
  for (let run = 0; run < 3; run++) {
    const start = performance.now();
    read(xml);
    shortest = Math.min(shortest, performance.now() - start);
  }
  return shortest;
}

describe("the time for hostile documents grows linearly", () => {
  // 16 times the size takes 16 times as long, and 256 times when it is quadratic.
  it.each(Object.entries(HOSTILE))("%s", (_name, document) => {
    read(document(1));
    const small = Math.max(millisecondsFor(document(1)), 1);
    expect(millisecondsFor(document(16)) / small).toBeLessThan(100);
  });
});

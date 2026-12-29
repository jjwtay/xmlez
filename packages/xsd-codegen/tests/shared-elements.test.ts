/** An element that is on its own in the content and also in a repeated choice or a substitution group. */

import { describe, expect, it } from "vitest";

import type { CodegenStyle } from "@xmlez/xsd-codegen";

import {
  A,
  B,
  C,
  choice,
  extending,
  generateFrom,
  mixedSchemaOf,
  schemaOf,
  sequence,
  warningsOf,
  written,
} from "./content-models.js";

const STYLES: readonly CodegenStyle[] = ["interface", "type", "class"];

const many = (particle: string): string =>
  particle.replace(/^<[\w:]+/, `$& minOccurs="0" maxOccurs="unbounded"`);
const Z = `<xs:element name="z" type="xs:string"/>`;
const REQUIRED_A = `<xs:element name="a" type="xs:string"/>`;
const [H, G] = [`<xs:element ref="t:h"/>`, `<xs:element ref="t:g"/>`];
const SUBSTITUTES = `<xs:element name="h" type="xs:string"/><xs:element name="g" type="xs:string" substitutionGroup="t:h"/>`;
/** The particle, with the type Base. */
const typed = (particle: string): string => particle.replace("xs:string", "t:Base");
const AB = many(choice(A, B));
const AC = many(choice(A, C));

/** `extending`, with a substitution group. */
const extendingH = (base: string, own: string): string =>
  extending(base, own).replace("</xs:schema>", `${SUBSTITUTES}</xs:schema>`);

const places = (names: string): string =>
  `element "r": the order of an element with more than one place in the content is not kept: ${names}`;

/** The properties of the root's declaration, without comments and its kind. */
async function propertiesOf(xsd: string): Promise<string> {
  const { code } = await generateFrom(xsd);
  const [, extended = "", body = ""] =
    /export interface R( extends \w+)? \{([^]*?)\n\}/.exec(code) ?? [];
  const properties = body
    .replaceAll(/\/\*\*[^]*?\*\//g, "")
    .replaceAll("readonly ", "")
    .replaceAll(/\s+/g, " ")
    .replace('kind: "r";', "");
  return `${extended} ${properties}`.replaceAll(/\s+/g, " ").trim();
}

describe("an element on its own and in a union", () => {
  type Row = readonly [
    label: string,
    xsd: string,
    properties: string,
    warnings: readonly string[],
    documents: Readonly<Record<string, string>>,
  ];

  const rows: readonly Row[] = [
    [
      "(a | b)*, z, a",
      schemaOf(sequence(AB, Z, REQUIRED_A)),
      "items: (RA | RB)[]; z: string;",
      [places('"a"')],
      { "a b z a": "a b a z", "z a": "a z" },
    ],
    [
      "h, g",
      schemaOf(sequence(H, G), SUBSTITUTES),
      "h: (H | G)[];",
      [],
      { "g g": "g g", "h g": "h g" },
    ],
    [
      "g, h",
      schemaOf(sequence(G, H), SUBSTITUTES),
      "h: (H | G)[];",
      [],
      { "g g": "g g", "g h": "g h" },
    ],
    [
      "(a | b)*, z, (a | c)*",
      schemaOf(sequence(AB, Z, AC)),
      "items?: (RA | RB | RC)[]; z: string;",
      [places('"a"')],
      { "b a z c a": "b a c a z", "a b z": "a b z" },
    ],
    [
      "(a | b)*, c, (a | c)*",
      schemaOf(sequence(AB, C, AC)),
      "items?: (RA | RB | RC)[];",
      [],
      { "b a c c a": "b a c c a" },
    ],
    [
      "(a | b)*, z, (c | (a, z))*",
      schemaOf(sequence(AB, Z, many(choice(C, sequence(A, Z))))),
      "items?: (RA | RB)[]; z: string[]; c?: string[];",
      ['element "r": the order of elements in a repeated choice with a sequence is not kept'],
      { "b z a z c": "b a z z c" },
    ],
    [
      "a base type's (a | b)*, z, then a",
      extending(sequence(AB, Z), sequence(REQUIRED_A)),
      "items: (BaseA | BaseB)[]; z: string;",
      [places('"a"')],
      { "a b z a": "a b a z" },
    ],
    [
      "a base type's a, then (a | b)*",
      extending(sequence(A), AB),
      "items?: (RA | RB)[];",
      [],
      { "a b a": "a b a", b: "b" },
    ],
    [
      "a base type's a*, z, then (a | b)*",
      extending(sequence(many(REQUIRED_A), Z), AB),
      "items?: (RA | RB)[]; z: string;",
      [places('"a"')],
      { "a z b a": "a b a z" },
    ],
    [
      "a base type's h, then g",
      extendingH(sequence(H), sequence(G)),
      "h: (H | G)[];",
      [],
      { "g g": "g g", "h g": "h g" },
    ],
    [
      "a base type's g, then h",
      extendingH(sequence(G), sequence(H)),
      "h: (H | G)[];",
      [],
      { "g h": "g h" },
    ],
  ];

  it.each(rows)(
    "is read by one array: %s",
    async (_label, xsd, properties, warnings, documents) => {
      expect(await propertiesOf(xsd)).toBe(properties);
      expect(await warningsOf(xsd)).toEqual(warnings);
      for (const style of STYLES) {
        expect(await written(xsd, Object.keys(documents), { style })).toEqual(
          Object.values(documents),
        );
      }
    },
  );

  it("gives the array a free name when it takes the place of an element", async () => {
    const items = `<xs:element name="items" type="xs:string"/>`;
    const xsd = extending(sequence(REQUIRED_A, items), AB);
    expect(await propertiesOf(xsd)).toBe("itemsElement: (RA | RB)[]; items: string;");
    expect(await written(xsd, ["a items b"])).toEqual(["a b items"]);
  });

  it("gets no types that only an element on its own needs", async () => {
    const derived = `<xs:complexType name="Base"/><xs:complexType name="Derived"><xs:complexContent><xs:extension base="t:Base"/></xs:complexContent></xs:complexType>`;
    const content = many(choice(typed(A), typed(B)));
    const { code } = await generateFrom(schemaOf(sequence(content, typed(REQUIRED_A)), derived));
    expect(code).toContain("items: readonly (RA | RADerived | RB | RBDerived)[];");
    expect(code).not.toMatch(/BaseDefault|DerivedTyped/);
  });

  it("is part of the content of a mixed base type", async () => {
    const xsd = extending(sequence(A, B), sequence(A)).replaceAll(
      "<xs:complexType name",
      `<xs:complexType mixed="true" name`,
    );
    expect(await propertiesOf(xsd)).toBe("content?: (string | BaseA | BaseB)[];");
    expect(await written(xsd, ["a b a"])).toEqual(["a b a"]);
  });
});

describe("what could be read before", () => {
  it("keeps an array for each element of a, (a | b)*", async () => {
    const xsd = schemaOf(sequence(A, AB));
    expect(await propertiesOf(xsd)).toBe("a?: string[]; b?: string[];");
    expect(await warningsOf(xsd)).toEqual([
      'element "r": the order of elements in a repeated choice is not kept',
    ]);
  });

  it("keeps the union of mixed content", async () => {
    const xsd = mixedSchemaOf(sequence(AB, A));
    expect(await propertiesOf(xsd)).toBe("content?: (string | RA | RB)[];");
  });
});

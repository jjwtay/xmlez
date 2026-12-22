/** Warnings for content models whose elements are written in another order than a document has them. */

import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import {
  A,
  ANY,
  B,
  C,
  all,
  choice,
  extending,
  mixedSchemaOf,
  schemaOf,
  sequence,
  warningsOf,
  written,
} from "./content-models.js";

/** The particle, with another `maxOccurs`. */
const repeated = (particle: string, max = "unbounded"): string =>
  particle.replace(/^<[\w:]+/, `$& maxOccurs="${max}"`);

const GROUP_REF = `<xs:group ref="t:G"/>`;
const groupOf = (particle: string): string => `<xs:group name="G">${particle}</xs:group>`;

/** `h`, for which `g` can be substituted. */
const SUBSTITUTES = `<xs:element name="h" type="xs:string"/><xs:element name="g" type="xs:string" substitutionGroup="t:h"/>`;
const [H, G] = [`<xs:element ref="t:h"/>`, `<xs:element ref="t:g"/>`];

const REPEATED_SEQUENCE = 'element "r": the order of elements in a repeated sequence is not kept';
const REPEATED_CHOICE = 'element "r": the order of elements in a repeated choice is not kept';
const places = (names: string): string =>
  `element "r": the order of an element with more than one place in the content is not kept: ${names}`;

describe("a warning for a repeated sequence", () => {
  it.each<[string, string]>([
    ["(a, b)*", schemaOf(repeated(sequence(A, B)))],
    ["(a, b){2}", schemaOf(repeated(sequence(A, B), "2"))],
    ["a repeated group", schemaOf(repeated(GROUP_REF), groupOf(sequence(A, B)))],
    ["(a, any)*", schemaOf(repeated(sequence(A, ANY)))],
    ["(any, a, any)*", schemaOf(repeated(sequence(ANY, A, ANY)))],
    ["(a, (b | c))*", schemaOf(repeated(sequence(A, choice(B, C))))],
    ["((a, b))*", schemaOf(repeated(sequence(sequence(A, B))))],
    [
      "((a, b), c)*, nested and repeated",
      schemaOf(repeated(sequence(repeated(sequence(A, B)), C))),
    ],
    ["(a, b, a)*", schemaOf(repeated(sequence(A, B, A)))],
    ["a choice with one branch", schemaOf(repeated(choice(sequence(A, B))))],
    ["mixed (a, any)*", mixedSchemaOf(repeated(sequence(A, ANY)))],
    ["an extension", extending(sequence(A), repeated(sequence(B, C)))],
  ])("is given once: %s", async (_label, xsd) => {
    expect(await warningsOf(xsd)).toEqual([REPEATED_SEQUENCE]);
  });

  it("is given once for a base type, and not for its extension", async () => {
    expect(await warningsOf(extending(repeated(sequence(A, B)), sequence(C)))).toEqual([
      'complexType "Base": the order of elements in a repeated sequence is not kept',
    ]);
  });

  it("is not given beside the one for a repeated choice", async () => {
    expect(await warningsOf(schemaOf(repeated(choice(A, sequence(B, C)))))).toEqual([
      'element "r": the order of elements in a repeated choice with a sequence is not kept',
    ]);
    expect(await warningsOf(schemaOf(repeated(sequence(choice(A, B, ANY)))))).toEqual([
      REPEATED_CHOICE,
    ]);
  });

  it("is the one for a repeated choice in mixed content with a wildcard", async () => {
    const xsd = mixedSchemaOf(repeated(choice(A, ANY)));
    expect(await warningsOf(xsd)).toEqual([REPEATED_CHOICE]);
    expect(await written(xsd, ["x:p a"])).toEqual(["a x:p"]);
  });

  it("says what happens to a document", async () => {
    expect(await written(schemaOf(repeated(sequence(A, B))), ["a b a b"])).toEqual(["a a b b"]);
  });
});

describe("a warning for an element with more than one place", () => {
  it.each<[string, string, string]>([
    ["a, b, a", schemaOf(sequence(A, B, A)), '"a"'],
    ["a, b, c, b, a", schemaOf(sequence(A, B, C, B, A)), '"b", "a"'],
    ["(a, b) | (b, c, a)", schemaOf(choice(sequence(A, B), sequence(B, C, A))), '"a"'],
    ["(a, b) | (b, a)", schemaOf(choice(sequence(A, B), sequence(B, A))), '"a"'],
    ["(a | b)*, c, a", schemaOf(sequence(repeated(choice(A, B)), C, A)), '"a"'],
    ["a head and its substitute", schemaOf(sequence(H, C, G), SUBSTITUTES), '"g"'],
    ["a substitute and its head", schemaOf(sequence(G, C, H), SUBSTITUTES), '"h"'],
    ["a base type and its extension", extending(sequence(A, B), sequence(A)), '"a"'],
  ])("is given: %s", async (_label, xsd, names) => {
    expect(await warningsOf(xsd)).toEqual([places(names)]);
  });

  it("is given beside the one for a repeated sequence, when both lose something", async () => {
    const xsd = schemaOf(sequence(repeated(sequence(A, B)), C, A));
    expect(await warningsOf(xsd)).toEqual([REPEATED_SEQUENCE, places('"a"')]);
  });

  it("says what happens to a document", async () => {
    const xsd = schemaOf(choice(sequence(A, B), sequence(B, C, A)));
    expect(await written(xsd, ["a b", "b c a"])).toEqual(["a b", "a b c"]);
  });
});

/**
 * An element that is an array in the base type is declared again, and written
 * in the extension's place. Otherwise the base type's properties are copied,
 * and it is written in the base type's place.
 */
describe("an element that a base type and its extension both have", () => {
  const MANY_A = repeated(A);

  it.each<[string, string, string, string]>([
    ["(a, b), then a*", extending(sequence(A, B), sequence(MANY_A)), "a b a", "a a b"],
    ["b | c, then b*", extending(choice(B, C), sequence(repeated(B))), "c b", "b c"],
    ["(a*, b), then a", extending(sequence(MANY_A, B), sequence(A)), "a b", "b a"],
    ["a*, then b | a", extending(sequence(MANY_A), choice(B, A)), "a b", "b a"],
    ["a*, then any | a", extending(sequence(MANY_A), choice(ANY, A)), "a x:p", "x:p a"],
  ])("gives a warning when it is written elsewhere: %s", async (_label, xsd, document, result) => {
    expect(await warningsOf(xsd)).toEqual([places(result === "b c" ? '"b"' : '"a"')]);
    expect(await written(xsd, [document])).toEqual([result]);
  });

  it.each<[string, string, readonly string[]]>([
    ["a, then b | a*", extending(sequence(A), choice(B, MANY_A)), ["a b", "a a"]],
    ["a, then any | a*", extending(sequence(A), choice(ANY, MANY_A)), ["a x:p", "a a"]],
    ["b, then b*, c", extending(sequence(B), sequence(repeated(B), C)), ["b b c"]],
    ["(b, a*), then a", extending(sequence(B, MANY_A), sequence(A)), ["b a a"]],
  ])("gives none when nothing is out of place: %s", async (_label, xsd, documents) => {
    expect(await warningsOf(xsd)).toEqual([]);
    expect(await written(xsd, documents)).toEqual(documents);
  });

  it("gives a warning when it is in a repeated choice of both", async () => {
    const xsd = extending(
      sequence(repeated(choice(A, B)), C),
      repeated(choice(A, `<xs:element name="d" type="xs:string"/>`)),
    );
    expect(await warningsOf(xsd)).toEqual([places('"a"')]);
  });

  it("is not reported again for what the base type loses by itself", async () => {
    const order = "the order of an xs:any and the elements that can follow it is not kept";
    expect(await warningsOf(extending(sequence(ANY, A, ANY), sequence(B)))).toEqual([
      `complexType "Base": ${order}: "a"`,
    ]);
    expect(await warningsOf(extending(sequence(A, B, A), sequence(C)))).toEqual([
      places('"a"').replace('element "r"', 'complexType "Base"'),
    ]);
  });
});

describe("no warning when the order is kept", () => {
  it.each<[string, string, readonly string[]]>([
    ["(a)*", schemaOf(repeated(sequence(A))), ["a a"]],
    ["(any)*", schemaOf(repeated(sequence(ANY))), ["x:p x:q"]],
    ["((a | b))*", schemaOf(repeated(sequence(choice(A, B)))), ["b a b"]],
    ["(a | b)*, c", schemaOf(sequence(repeated(choice(A, B)), C)), ["b a c"]],
    ["mixed (a, b)*", mixedSchemaOf(repeated(sequence(A, B))), ["a b a b"]],
    ["mixed a, b, a", mixedSchemaOf(sequence(A, B, A)), ["a b a"]],
    ["a, a, b", schemaOf(sequence(A, A, B)), ["a a b"]],
    ["(a, b) | (a, c)", schemaOf(choice(sequence(A, B), sequence(A, C))), ["a b", "a c"]],
    ["(a, b) without repetition", schemaOf(repeated(sequence(A, B), "1")), ["a b"]],
  ])("%s", async (_label, xsd, documents) => {
    expect(await warningsOf(xsd)).toEqual([]);
    expect(await written(xsd, documents)).toEqual(documents);
  });

  it("xs:all, whose elements can come in any order", async () => {
    expect(await warningsOf(schemaOf(all(A, B)))).toEqual([]);
    expect(await warningsOf(extending(all(A, B), all(C)))).toEqual([]);
  });
});

describe("the W3C XML Signature schema", () => {
  it("gets a warning for each type that loses an order", async () => {
    const xsd = await readFile(
      new URL("fixtures/xmldsig-core-schema.xsd", import.meta.url),
      "utf8",
    );
    const { diagnostics } = await generateTypesFromXsd("dsig.xsd", { adapter, load: () => xsd });
    expect(
      diagnostics
        .map(({ message }) => message)
        .filter((message) => message.includes("the order of")),
    ).toEqual([
      'complexType "X509DataType": the order of elements in a repeated choice is not kept',
      'complexType "TransformType": the order of elements in a repeated choice is not kept',
      'complexType "KeyInfoType": the order of elements in a repeated choice is not kept',
      'complexType "SPKIDataType": the order of elements in a repeated sequence is not kept',
    ]);
  });
});

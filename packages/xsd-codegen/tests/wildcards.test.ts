/** The order of `xs:any` content among a type's elements: in the types, and in documents built from them. */

import { describe, expect, it } from "vitest";

import type { CodegenStyle } from "@xmlez/xsd-codegen";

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

describe("the order of a wildcard among elements", () => {
  it.each<[string, string, readonly string[]]>([
    ["before an element", schemaOf(sequence(ANY, A)), ["x:p a"]],
    ["between elements", schemaOf(sequence(A, ANY, B)), ["a x:p b"]],
    ["after the elements", schemaOf(sequence(A, B, ANY)), ["a b x:p"]],
    ["next to another wildcard", schemaOf(sequence(A, ANY, ANY, B)), ["a x:p x:q b"]],
    ["in nested sequences", schemaOf(sequence(sequence(A, ANY), sequence(B))), ["a x:p b"]],
    ["before a choice", schemaOf(sequence(ANY, choice(A, B))), ["x:p a", "x:p b"]],
    [
      "at the end of each branch of a choice",
      schemaOf(choice(sequence(A, ANY), sequence(B, ANY))),
      ["a x:p", "b x:p"],
    ],
    [
      "in a group",
      schemaOf(
        sequence(`<xs:group ref="t:G"/>`, C),
        `<xs:group name="G">${sequence(A, ANY)}</xs:group>`,
      ),
      ["a x:p c"],
    ],
    ["in a base type", extending(sequence(A, ANY), sequence(B)), ["a x:p b"]],
    ["in a base type and first", extending(sequence(A, ANY), sequence(ANY)), ["a x:p x:q"]],
    ["in an extension", extending(sequence(A), sequence(ANY, B)), ["a x:p b"]],
  ])("is kept without a warning: %s", async (_label, xsd, documents) => {
    expect(await warningsOf(xsd)).toEqual([]);
    expect(await written(xsd, documents)).toEqual(documents);
  });

  it.each<CodegenStyle>(["type", "class"])("is kept with style %s", async (style) => {
    expect(await written(schemaOf(sequence(A, ANY, B)), ["a x:p b"], { style })).toEqual([
      "a x:p b",
    ]);
  });

  it.each<CodegenStyle>(["interface", "type", "class"])(
    "is kept with style %s when a base type and its extension both have one",
    async (style) => {
      const anyAttribute = `<xs:anyAttribute namespace="##other"/>`;
      const xsd = extending(sequence(A, ANY) + anyAttribute, sequence(ANY, B) + anyAttribute);
      expect(await written(xsd, ["a x:p b"], { style })).toEqual(["a x:p b"]);
    },
  );

  it("has a warning for an element between the wildcards of a base type and its extension", async () => {
    const content = sequence(ANY, `<xs:element name="a" type="xs:string" maxOccurs="2"/>`);
    const xsd = extending(content, content);
    expect(await written(xsd, ["a x:p a"])).toEqual(["x:p a a"]);
    expect(await warningsOf(xsd)).toEqual([
      `element "r": the order of an xs:any and the elements that can follow it is not kept: "a"`,
    ]);
  });

  it("does not matter in xs:all, which gives no warning", async () => {
    expect(await warningsOf(schemaOf(all(A, ANY, B)))).toEqual([]);
    expect(await warningsOf(schemaOf(all(ANY, A, B, ANY)))).toEqual([]);
    expect(await warningsOf(extending(all(A, ANY), all(B, ANY)))).toEqual([]);
  });

  it("is last in mixed content, whose elements and text are one property", async () => {
    expect(await warningsOf(mixedSchemaOf(sequence(A, ANY)))).toEqual([]);
    expect(await written(mixedSchemaOf(sequence(A, ANY)), ["a x:p"])).toEqual(["a x:p"]);
    expect(await warningsOf(mixedSchemaOf(sequence(A, ANY, B)))).toEqual([
      'element "r": the order of an xs:any and the elements that can follow it is not kept: "b"',
    ]);
  });
});

describe("a warning when an element that can follow a wildcard is written before it", () => {
  it.each<[string, string, string]>([
    ["two wildcards", schemaOf(sequence(A, ANY, B, ANY)), '"b"'],
    ["several elements", schemaOf(sequence(ANY, A, choice(B, C), ANY)), '"a", "b", "c"'],
    ["an element twice", schemaOf(sequence(A, ANY, A)), '"a"'],
    [
      "a wildcard in another branch",
      schemaOf(choice(sequence(A, ANY, B), sequence(C, ANY))),
      '"b"',
    ],
    ["a wildcard first in one branch", schemaOf(choice(sequence(ANY, A), sequence(B, ANY))), '"a"'],
    ["a base type's wildcard", extending(sequence(A, ANY), sequence(B, ANY)), '"b"'],
    ["an element of the base type", extending(sequence(A, ANY, B), sequence(C, ANY)), '"b", "c"'],
    [
      "a repeated choice",
      schemaOf(
        sequence(ANY, choice(A, B).replace("<xs:choice>", `<xs:choice maxOccurs="9">`), ANY),
      ),
      '"a", "b"',
    ],
  ])("is given for %s", async (_label, xsd, names) => {
    expect(await warningsOf(xsd)).toEqual([
      `element "r": the order of an xs:any and the elements that can follow it is not kept: ${names}`,
    ]);
  });

  it("still writes every element", async () => {
    expect(await written(schemaOf(sequence(A, ANY, B, ANY)), ["a x:p b x:q"])).toEqual([
      "a b x:p x:q",
    ]);
  });
});

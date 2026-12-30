/** Types that keep the order of their elements in an array, with the option `ordered`. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, expectTypeOf, it } from "vitest";
import { validateXML } from "xmllint-wasm";

import { generateTypesFromXsd, type CodegenOptions } from "@xmlez/xsd-codegen";

import {
  ANY,
  choice,
  extending,
  generateFrom,
  mixedSchemaOf,
  moduleOf,
  schemaOf,
  sequence,
  warningsOf,
  written,
} from "./content-models.js";

/** An element that occurs once, or as often as the suffix of its name says: `a?`, `a*`, `a+`. */
const el = (text: string, attributes = ""): string => {
  const [, name = "", suffix = ""] = /^(\w+)([?*+]?)$/.exec(text) ?? [];
  const min = suffix === "?" || suffix === "*" ? ` minOccurs="0"` : "";
  const max = suffix === "*" || suffix === "+" ? ` maxOccurs="unbounded"` : "";
  return `<xs:element name="${name}" type="xs:string"${min}${max}${attributes}/>`;
};
const seq = (...items: readonly string[]): string =>
  sequence(...items.map((item) => (item.startsWith("<") ? item : el(item))));
const alt = (...items: readonly string[]): string =>
  choice(...items.map((item) => (item.startsWith("<") ? item : el(item))));
const occurs = (particle: string, attributes: string): string =>
  particle.replace(/^<[\w:]+/, `$& ${attributes}`);
const many = (particle: string): string => occurs(particle, `maxOccurs="unbounded"`);
const any = (particle: string): string => occurs(particle, `minOccurs="0" maxOccurs="unbounded"`);

const [BASE, R] = ["{urn:t}Base", "{urn:t}r"];
const KV = many(seq("k", "v"));
const K_OR_V = any(alt("k", "v"));

/** The head and the properties of an interface, such as `R extends Base: k[] v tail?`. */
function shape(code: string, name = "R"): string {
  const [, base, body = ""] =
    new RegExp(`export interface ${name}(?: extends (\\w+))? \\{([^]*?)\\n\\}`).exec(code) ?? [];
  const props = [...body.matchAll(/^ {2}readonly (\w+)(\??): (.*);$/gm)]
    .filter(([, prop]) => prop !== "kind")
    .map(([, prop = "", optional = "", type = ""]) => {
      const union = /^readonly \((.*)\)\[\]$/.exec(type)?.[1];
      const members = union
        ?.split(" | ")
        .map((member) => new RegExp(`interface ${member}\\b[^]*?kind: "(\\w+)"`).exec(code)?.[1])
        .join("|");
      return `${prop}${members === undefined ? (type.endsWith("[]") ? "[]" : "") : `(${members})`}${optional}`;
    });
  return `${base === undefined ? "" : `extends ${base}: `}${props.join(" ")}`;
}

/** The shape of `r` with the content, when it is ordered. */
const required = async (content: string): Promise<string> =>
  shape((await generateFrom(schemaOf(content), { ordered: [R] })).code);

const extension = (name: string, base: string, own: string): string =>
  `<xs:complexType name="${name}"><xs:complexContent><xs:extension base="t:${base}">${own}</xs:extension></xs:complexContent></xs:complexType>`;

const attribute = (name: string): string => `<xs:attribute name="${name}" type="xs:string"/>`;

/** Expects libxml2 to accept documents that are given as names, as in `written`. */
async function expectValid(xsd: string, documents: readonly string[]): Promise<void> {
  const { valid, rawOutput } = await validateXML({
    schema: { fileName: "r.xsd", contents: xsd },
    xml: documents.map((names, index) => ({
      fileName: `${index}.xml`,
      contents: `<r xmlns="urn:t" xmlns:x="urn:x">${names.replaceAll(/\S+/g, "<$&/>")}</r>`,
    })),
  });
  expect(valid, rawOutput).toBe(true);
}

/** Generates with the types ordered, and expects documents to be written as they were read. */
async function expectKept(
  xsd: string,
  ordered: readonly string[],
  documents: readonly string[],
): Promise<string> {
  const { code, diagnostics } = await generateFrom(xsd, { ordered });
  expect(diagnostics).toEqual([]);
  // They are written as they were read, so what is written is valid too.
  await expectValid(xsd, documents);
  expect(await written(xsd, documents, { ordered })).toEqual(documents);
  return shape(code);
}

const failure = async (xsd: string, options: CodegenOptions): Promise<string> => {
  try {
    await generateFrom(xsd, options);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "no error";
};

/** A schema whose types `T0`, `T1`, … each extend the one before with a content. */
const chain = (...contents: readonly string[]): string =>
  schemaOf(
    `<xs:complexContent><xs:extension base="t:T${contents.length - 1}"/></xs:complexContent>`,
    contents
      .map((own, index) =>
        index === 0
          ? `<xs:complexType name="T0">${own}</xs:complexType>`
          : extension(`T${index}`, `T${index - 1}`, own),
      )
      .join(""),
  );
const T = (index: number): string => `{urn:t}T${index}`;

/** The errors for the type at an index, with that of its base type. */
const advice = (index: number, base: number): string =>
  `ordered: "${T(index)}" loses its order in its base type: name "${T(base)}"`;
const wildcardIn = (index: number): string =>
  `ordered: the order of "${T(index)}" cannot be kept, since an xs:any is part of it`;
const wildcardInBase = (index: number, base: number): string =>
  `ordered: the order of "${T(index)}" cannot be kept, since that of its base type "${T(base)}" cannot: an xs:any is part of it`;
const nothingInBase = (index: number, base: number): string =>
  `ordered: the order of "${T(index)}" cannot be kept, since its base type "${T(base)}" has no order to keep`;

const PLACES = "the order of an element with more than one place in the content is not kept";
const REPEATED = "the order of elements in a repeated sequence is not kept";

describe("the part of a type whose order is lost becomes one array", () => {
  it.each<[string, string, readonly string[], string]>([
    ["(k, v)+", KV, ["k v", "k v k v"], "items(k|v)"],
    ["p, n, p", seq("p", "n", "p"), ["p n p"], "items(p|n)"],
    ["((a, b) | c)+", many(alt(seq("a", "b"), "c")), ["c a b c", "a b a b", "c"], "items(a|b|c)"],
    ["(term, def?)+", many(seq("term", "def?")), ["term term def"], "items(term|def)"],
    ["head, (k, v)+, tail", seq("head", KV, "tail"), ["head k v k v tail"], "head items(k|v) tail"],
    ["id, p, n, p, end", seq("id", "p", "n", "p", "end"), ["id p n p end"], "id items(p|n) end"],
    [
      "(k, v)+, m, (a, b)+",
      seq(KV, "m", many(seq("a", "b"))),
      ["k v k v m a b a b"],
      "items(k|v) m itemsElement(a|b)",
    ],
    ["(k | v)*, z, k", seq(K_OR_V, "z", "k"), ["v k z k", "z k"], "items(k|v|z)"],
    ["v, (t, v)*", seq("v", any(seq("t", "v"))), ["v", "v t v t v"], "items(v|t)"],
    ["a, (a | b)*", seq("a", any(alt("a", "b"))), ["a b a b"], "items(a|b)"],
    [
      "(a, b) | (b, c, a)",
      alt(seq("a", "b"), seq("b", "c", "a")),
      ["a b", "b c a"],
      "items(a|b|c)",
    ],
    [
      "(x, y) | (y, z) | (z, x)",
      alt(seq("x", "y"), seq("y", "z"), seq("z", "x")),
      ["x y", "y z", "z x"],
      "items(x|y|z)",
    ],
    [
      "parts that overlap: (a, b)+, c, b",
      seq(many(seq("a", "b")), "c", "b"),
      ["a b a b c b"],
      "items(a|b|c)",
    ],
    [
      "(k, v)+ beside an element named items",
      seq("items", KV),
      ["items k v k v"],
      "items itemsElement(k|v)",
    ],
  ])("%s", async (_label, content, documents, expected) => {
    expect(await expectKept(schemaOf(content), [R], documents)).toBe(expected);
  });

  it.each<[string, string, readonly string[], string]>([
    ["before it", seq(alt("p", "q"), "k", "p"), ["p k p", "q k p"], "q? items(p|k)"],
    ["after it", seq("p", "k", alt("p", "q")), ["p k p", "p k q"], "items(p|k) q?"],
  ])(
    "another branch of a choice is a property %s",
    async (_label, content, documents, expected) => {
      expect(await expectKept(schemaOf(content), [R], documents)).toBe(expected);
    },
  );

  it("needs no array when another place in the type keeps the order", async () => {
    const xsd = extending(alt("b", "c"), seq("b*"));
    expect(await warningsOf(xsd)).toEqual([`element "r": ${PLACES}: "b"`]);
    expect(await expectKept(xsd, [R], ["b b", "c b b"])).toBe("c? b[]?");
  });

  it("counts an element that can be substituted as a place", async () => {
    const extra = `<xs:element name="h" type="xs:string"/><xs:element name="m" type="xs:string" substitutionGroup="t:h"/>`;
    const [h, m] = [`<xs:element ref="t:h"/>`, `<xs:element ref="t:m"/>`];
    const xsd = schemaOf(seq(m, "t", many(seq(h, "v"))), extra);
    expect(await expectKept(xsd, [R], ["m t h v m v"])).toBe("items(m|t|h|v)");
    const D = extending(many(seq(h, "v")), seq("t", m)).replace("</xs:schema>", `${extra}$&`);
    expect(await expectKept(D, [BASE], ["h v m v t m"])).toBe("items(h|m|v|t)");
  });

  it("reads the elements of a group, in every style", async () => {
    const xsd = schemaOf(
      many(seq(`<xs:group ref="t:G"/>`, "c")),
      `<xs:group name="G">${seq("a", "b")}</xs:group>`,
    );
    for (const style of ["interface", "type", "class"] as const) {
      expect(await warningsOf(xsd, { style, ordered: [R] })).toEqual([]);
      expect(await written(xsd, ["a b c a b c"], { style, ordered: [R] })).toEqual(["a b c a b c"]);
    }
  });

  it("requires the array when an element in it has to occur", async () => {
    expect(await required(many(seq("k?", "v")))).toBe("items(k|v)");
    expect(await required(any(seq("k", "v")))).toBe("items(k|v)?");
    expect(await required(occurs(seq("k?", "v?"), `minOccurs="2" maxOccurs="2"`))).toBe(
      "items(k|v)?",
    );
    expect(await required(alt(seq("a", "b", "a"), "c"))).toBe("items(a|b)? c?");
  });

  it("keeps nil elements, lists and types of their own", async () => {
    const xsd = schemaOf(
      many(
        sequence(
          `<xs:element name="k" type="xs:int" nillable="true"/>`,
          `<xs:element name="v"><xs:complexType><xs:attribute name="x" type="xs:int"/></xs:complexType></xs:element>`,
          `<xs:element name="l"><xs:simpleType><xs:list itemType="xs:int"/></xs:simpleType></xs:element>`,
        ),
      ),
    );
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [R] });
    expect(diagnostics).toEqual([]);
    expect(code).toContain("readonly items: readonly (RK | RKNil | RV | RL)[];");
    expect(code).toMatch(/interface RV \{[^}]*readonly x\?: number;/);
    expect(code).toMatch(/interface RL \{[^}]*readonly value: readonly number\[\];/);
  });

  it("no longer checks how often each element of the array occurs", async () => {
    const xsd = schemaOf(KV);
    expect(await written(xsd, ["k", "k k v"], { ordered: [R] })).toEqual(["k", "k k v"]);
    expect((await generateFrom(xsd, { ordered: [R] })).code).not.toContain("@minItems");
  });
});

describe("a repeated choice that has one element", () => {
  it.each([R, "*"])("loses no order, and has no warning when it is ordered: %s", async (name) => {
    const xsd = schemaOf(many(alt("a", seq("a"))));
    expect(await warningsOf(xsd)).toHaveLength(1);
    expect(await expectKept(xsd, [name], ["a a a"])).toBe("a[]?");
  });
});

describe("a base type and its extension", () => {
  const INHERITED = "extends Base: ";
  /** Base, extension, the ordered types, the extension, and documents that are kept. */
  it.each<[string, string, string, readonly string[], string, readonly string[]]>([
    ["(k, v)+ | z", KV, seq("z"), [BASE], `${INHERITED}z`, ["k v k v z"]],
    ["(k, v)+ | z, both", KV, seq("z"), [BASE, R], `${INHERITED}z`, ["k v k v z"]],
    ["(k, v)+ | z, all", KV, seq("z"), ["*"], `${INHERITED}z`, ["k v k v z"]],
    ["(k, v)+ | z?, all", KV, seq("z?"), ["*"], `${INHERITED}z?`, ["k v k v", "k v z"]],
    ["(k, v)+ | v", KV, seq("v"), [BASE], "items(k|v)", ["k v k v v"]],
    ["(k, v)+ | v, both", KV, seq("v"), [BASE, R], "items(k|v)", ["k v k v v"]],
    ["(k, v)+ | v, all", KV, seq("v"), ["*"], "items(k|v)", ["k v k v v"]],
    ["(k, v)+, tail | k", seq(KV, "tail"), seq("k"), [BASE], "items(k|v|tail)", ["k v tail k"]],
    ["(k, v)+, t | k, t", seq(KV, "t"), seq("k", "t"), [BASE], "items(k|v|t)", ["k v k v t k t"]],
    ["p, (k, v)+ | p, k", seq("p", KV), seq("p", "k"), [BASE], "items(p|k|v)", ["p k v k v p k"]],
    [
      "head, (k, v)+ | head, k",
      seq("head", KV),
      seq("head", "k"),
      ["*"],
      "items(head|k|v)",
      ["head k v k v head k"],
    ],
    ["(k | v)*, tail | k", seq(K_OR_V, "tail"), seq("k"), [R], "items(k|v|tail)", ["v k tail k"]],
    ["(k | v)* | x, k", K_OR_V, seq("x", "k"), [R], "items(k|v|x)", ["v k v x k"]],
    ["z*, (k, v)+ | z", seq("z*", KV), seq("z"), [R], "items(z|k|v)", ["z z k v k v z"]],
    ["z*, (k, v)+ | z, both", seq("z*", KV), seq("z"), [BASE, R], "items(z|k|v)", ["z k v k v z"]],
    ["z, (k, v)+ | z", seq("z", KV), seq("z"), [R], "items(z|k|v)", ["z k v k v z"]],
    ["z, (k, v)+ | z, all", seq("z", KV), seq("z"), ["*"], "items(z|k|v)", ["z k v k v z"]],
    ["t*, x | (t, u)+", seq("t*", "x"), many(seq("t", "u")), [R], "items(t|x|u)", ["t x t u t u"]],
    ["(k, v)+ | items", KV, seq("items"), [BASE], `${INHERITED}itemsElement`, ["k v k v items"]],
  ])("%s", async (_label, base, own, ordered, expected, documents) => {
    const xsd = extending(base, own);
    const { code, diagnostics } = await generateFrom(xsd, { ordered });
    expect(shape(code)).toBe(expected);
    // A type that is not named keeps its own warning.
    const isBaseNamed = ordered.includes(BASE) || ordered.includes("*");
    expect(diagnostics.filter(({ message }) => isBaseNamed || message.includes('"r"'))).toEqual([]);
    await expectValid(xsd, documents);
    expect(await written(xsd, documents, { ordered })).toEqual(documents);
  });

  it.each<[string, string, string, string]>([
    ["id, (k, v)+ | id", seq("id", KV), "id[] items(k|v)", "id id k v k v"],
    ["id*, (k, v)+ | id", seq("id*", KV), "extends Base: id[]", "k v k v id id"],
  ])("leaves %s with the base type named as it is", async (_label, base, expected, document) => {
    const xsd = extending(base, seq("id"));
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [BASE] });
    expect(shape(code)).toBe(expected);
    expect(diagnostics.map(({ message }) => message)).toEqual([`element "r": ${PLACES}: "id"`]);
    expect(await written(xsd, ["id k v k v id"], { ordered: [BASE] })).toEqual([document]);
  });

  it("orders a schema that is not deterministic, which libxml2 does not accept", async () => {
    const xsd = extending(seq(KV, "z*"), seq("z"));
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [BASE] });
    expect(diagnostics).toEqual([]);
    expect(shape(code)).toBe(`${INHERITED}z[]`);
    expect(await written(xsd, ["k v k v z z"], { ordered: [BASE] })).toEqual(["k v k v z z"]);
  });

  it("orders only the extension's own part, and leaves the warning of the base type", async () => {
    const xsd = extending(KV, many(seq("a", "b")));
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [R] });
    expect(shape(code)).toBe("extends Base: items(a|b)");
    expect(diagnostics.map(({ message }) => message)).toEqual([`complexType "Base": ${REPEATED}`]);
    expect(await written(xsd, ["k v a b a b"], { ordered: [R] })).toEqual(["k v a b a b"]);
  });

  it("gives separate properties to an extension whose array would hold an xs:any", async () => {
    const xsd = extending(seq(KV, ANY), seq("k"));
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [BASE] });
    expect(shape(code, "Base")).toBe("items(k|v) content[]?");
    expect(shape(code)).toBe("k[] v[] content[]?");
    expect(diagnostics.map(({ message }) => message)).toContain(`element "r": ${REPEATED}`);
    expect(await written(xsd, ["k v x:p k"], { ordered: [BASE] })).toEqual(["k k v x:p"]);
  });

  it("has a warning for a repeated choice of the base type that becomes separate again", async () => {
    const xsd = extending(seq("a*", any(alt("a", "b"))), seq(ANY, "b"));
    const { code, diagnostics } = await generateFrom(xsd, { ordered: ["*"] });
    expect(shape(code, "Base")).toBe("items(a|b)?");
    expect(shape(code)).toBe("a[]? content[]? b[]");
    expect(diagnostics.map(({ message }) => message)).toEqual([
      'element "r": the order of elements in a repeated choice is not kept',
    ]);
    expect(await written(xsd, ["b a x:p b"], { ordered: ["*"] })).toEqual(["a x:p b b"]);
  });

  it("keeps the warning of a base type whose content an extension reads again", async () => {
    const base = seq("b", any(alt("b", "c")), many(sequence(el("a"), ANY)));
    const xsd = extending(base, seq("c"));
    const warnings = await warningsOf(xsd, { ordered: ["*"] });
    expect(warnings).toContain(`complexType "Base": ${REPEATED}`);
  });

  it("does not ask for a base type that is named already", async () => {
    const xsd = schemaOf(
      `<xs:complexContent><xs:extension base="t:Second">${many(seq("k", "y"))}</xs:extension></xs:complexContent>`,
      `<xs:complexType name="Base">${KV}</xs:complexType>${extension("Second", "Base", seq(ANY, "k"))}`,
    );
    expect(await failure(xsd, { ordered: [BASE, R] })).toBe(
      `ordered: the order of "${R}" cannot be kept, since an xs:any is part of it`,
    );
  });

  it("orders extensions of extensions, each as far as it needs", async () => {
    const xsd = schemaOf(
      `<xs:complexContent><xs:extension base="t:Second">${seq("k")}</xs:extension></xs:complexContent>`,
      `<xs:complexType name="Base">${KV}</xs:complexType>${extension("Second", "Base", seq("z"))}${extension("Other", "Second", seq("y"))}`,
    );
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [BASE] });
    expect(diagnostics).toEqual([]);
    expect(shape(code, "Second")).toBe("extends Base: z");
    expect(shape(code, "Other")).toBe("extends Second: y");
    expect(shape(code)).toBe("items(k|v|z)");
    expect(await written(xsd, ["k v k v z k"], { ordered: [BASE] })).toEqual(["k v k v z k"]);
  });

  it("does not order a restriction with its base type, but by its own name", async () => {
    const xsd = extending(KV, KV).replaceAll("xs:extension", "xs:restriction");
    expect(await warningsOf(xsd, { ordered: [BASE] })).toEqual([`element "r": ${REPEATED}`]);
    expect(await warningsOf(xsd, { ordered: [R] })).toEqual([`complexType "Base": ${REPEATED}`]);
    expect(await written(xsd, ["k v k v"], { ordered: [R] })).toEqual(["k v k v"]);
  });

  it("keeps the attributes of both, and the names of the types of elements", async () => {
    const xsd = extending(`${KV}${attribute("one")}`, `${seq("v")}${attribute("two")}`);
    const { code } = await generateFrom(xsd, { ordered: [BASE] });
    expect(shape(code)).toBe("one? two? items(k|v)");
    expect(code).toContain("items: readonly (BaseK | BaseV)[]");
    expect(code).not.toContain("RK");
  });
});

describe("a part that cannot be ordered", () => {
  it("keeps its warning, beside one that is ordered", async () => {
    const xsd = schemaOf(seq(KV, "m", many(sequence(el("a"), ANY))));
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [R] });
    expect(shape(code)).toBe("items(k|v) m a[] content[]?");
    expect(diagnostics.map(({ message }) => message)).toEqual([`element "r": ${REPEATED}`]);
  });

  it("is only the part around the xs:any", async () => {
    const xsd = schemaOf(sequence(ANY, KV, ANY));
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [R] });
    expect(shape(code)).toBe("items(k|v) content[]?");
    expect(diagnostics.map(({ message }) => message)).toEqual([
      expect.stringContaining("the order of an xs:any and the elements that can follow it"),
    ]);
  });

  it("has a warning for an element between two places of an xs:any", async () => {
    const xsd = schemaOf(seq(KV, ANY, alt(sequence(el("i"), ANY), el("i*"), el("c")), "i"));
    const { diagnostics } = await generateFrom(xsd, { ordered: [R] });
    expect(await written(xsd, ["k v i x:p i"], { ordered: [R] })).toEqual(["k v x:p i i"]);
    expect(diagnostics.map(({ message }) => message)).toEqual([
      `element "r": the order of an xs:any and the elements that can follow it is not kept: "i"`,
    ]);
  });

  it('is left as it is with "*"', async () => {
    const xsd = schemaOf(many(sequence(el("a"), el("b"), ANY)));
    expect(await generateFrom(xsd, { ordered: ["*"] })).toEqual(await generateFrom(xsd));
  });
});

describe('"*"', () => {
  it("orders each type that loses an order, also types without a name", async () => {
    const inner = `<xs:element name="i"><xs:complexType>${KV}</xs:complexType></xs:element>`;
    const xsd = schemaOf(
      sequence(inner),
      `<xs:complexType name="T">${seq("p", "n", "p")}</xs:complexType>`,
    );
    const { code, diagnostics } = await generateFrom(xsd, { ordered: ["*"] });
    expect(diagnostics).toEqual([]);
    expect(shape(code, "RI")).toBe("items(k|v)");
    expect(shape(code, "T")).toBe("items(p|n)");
  });

  it("orders an extension that loses an order when its base type is ordered", async () => {
    const xsd = extending(seq(alt("b", "c"), "b"), seq("c?"));
    expect(await expectKept(xsd, ["*"], ["c b c", "b b c", "c b"])).toBe("items(b|c)");
    // With only the base type named, the extension says so.
    expect(await warningsOf(xsd, { ordered: [BASE] })).toEqual([`element "r": ${PLACES}: "c"`]);
    expect(await warningsOf(xsd, { ordered: [BASE, R] })).toEqual([]);
  });

  it("changes nothing where no order is lost", async () => {
    for (const xsd of [
      schemaOf(seq("a", K_OR_V, "b")),
      mixedSchemaOf(KV),
      extending(seq("a"), seq("b")),
    ]) {
      expect(await generateFrom(xsd, { ordered: ["*"] })).toEqual(await generateFrom(xsd));
    }
  });
});

describe("a type that is named", () => {
  it("is the type when an element has the same name", async () => {
    const xsd = schemaOf(KV, `<xs:complexType name="r">${seq("p", "n", "p")}</xs:complexType>`);
    const { code, diagnostics } = await generateFrom(xsd, { ordered: [R] });
    expect(shape(code)).toBe("k[] v[]");
    expect(shape(code, "RType")).toBe("items(p|n)");
    expect(diagnostics.map(({ message }) => message)).toEqual([`element "r": ${REPEATED}`]);
  });

  it("needs no namespace when the schema has none", async () => {
    const xsd = schemaOf(KV).replace(`targetNamespace="urn:t"`, "");
    expect(await warningsOf(xsd, { ordered: ["r"] })).toEqual([]);
  });

  it("is ordered with what xs:redefine makes of it", async () => {
    const XS = `xmlns:xs="http://www.w3.org/2001/XMLSchema"`;
    const files: Readonly<Record<string, string>> = {
      "main.xsd": `<xs:schema ${XS}><xs:redefine schemaLocation="old.xsd"><xs:complexType name="T"><xs:complexContent><xs:extension base="T">${seq("z")}</xs:extension></xs:complexContent></xs:complexType></xs:redefine></xs:schema>`,
      "old.xsd": `<xs:schema ${XS}><xs:complexType name="T">${KV}</xs:complexType><xs:element name="e" type="T"/></xs:schema>`,
    };
    const { code, diagnostics } = await generateTypesFromXsd("main.xsd", {
      adapter,
      load: (location) => files[location] ?? "",
      ordered: ["T"],
    });
    expect(diagnostics).toEqual([]);
    expect(shape(code, "TOriginal")).toBe("items(k|v)");
  });

  it.each<[string, string, CodegenOptions, string]>([
    ["is unknown", schemaOf(KV), { ordered: ["r"] }, 'ordered: the schema has no type "r"'],
    [
      "is an element with a named type",
      schemaOf(KV, `<xs:complexType name="T"/><xs:element name="e" type="t:T"/>`),
      { ordered: ["{urn:t}e"] },
      'ordered: element "{urn:t}e" has no type of its own; name its type "{urn:t}T"',
    ],
    [
      "has no order to keep",
      schemaOf(seq("a", "b")),
      { ordered: [R] },
      `ordered: "${R}" has no order to keep: the generated types keep it already`,
    ],
    [
      "is simple",
      schemaOf(KV, `<xs:simpleType name="S"><xs:restriction base="xs:string"/></xs:simpleType>`),
      { ordered: ["{urn:t}S"] },
      'ordered: "{urn:t}S" has no order to keep: the generated types keep it already',
    ],
    [
      "has only a part with an xs:any",
      schemaOf(many(sequence(el("a"), ANY))),
      { ordered: [R] },
      `ordered: the order of "${R}" cannot be kept, since an xs:any is part of it`,
    ],
    ...(["z", "v"] as const).map((own): [string, string, CodegenOptions, string] => [
      `loses its order in the base type, and adds ${own}`,
      extending(KV, seq(own)),
      { ordered: [R] },
      `ordered: "${R}" loses its order in its base type: name "${BASE}"`,
    ]),
    [
      "loses its own order too, and repeats an element of the base type's part",
      extending(seq("id", KV), seq("id", "k")),
      { ordered: [R] },
      `ordered: "${R}" loses its order in its base type: name "${BASE}"`,
    ],
    [
      "is used with roundTrip",
      schemaOf(KV),
      { ordered: [R], roundTrip: true },
      "ordered cannot be used together with roundTrip",
    ],
  ])("is an error when it %s", async (_label, xsd, options, message) => {
    expect(await failure(xsd, options)).toBe(message);
  });
});

describe("the advice to name a base type", () => {
  const KV_ANY = seq(KV, ANY);
  const K_ANY = many(sequence(el("k"), ANY));

  it.each<[string, readonly string[], string]>([
    ["an xs:any follows the base type's part", [KV_ANY, seq("k")], wildcardIn(1)],
    ["a type is between them", [KV_ANY, seq("x"), seq("k")], wildcardIn(2)],
    ["a part is between them", [KV_ANY, many(seq("m", "n")), seq("k", "m")], wildcardIn(2)],
    ["the xs:any is its own", [KV, seq(ANY, "k")], wildcardIn(1)],
    ["the base type repeats an xs:any", [K_ANY, seq("z")], wildcardInBase(1, 0)],
    ["the base type is around an xs:any", [seq("a", ANY, "a+"), seq("b?")], wildcardInBase(1, 0)],
    ["the xs:any is in between", [KV, seq(ANY, "k"), seq("k")], wildcardInBase(2, 1)],
    [
      "the base type has a repeated choice",
      [seq("v"), many(alt("k", "v")), seq("n", "v")],
      nothingInBase(2, 1),
    ],
    [
      "the base type has a choice that can be left out",
      [seq("c", "c"), seq(any(alt("c+", "a+")), "d"), seq("d*", "c*")],
      nothingInBase(2, 1),
    ],
    [
      "only a base type loses an order",
      [seq("v"), many(alt("k", "v")), seq("n", "v"), seq("z")],
      nothingInBase(3, 1),
    ],
  ])("is not given when it does not help: %s", async (_label, contents, message) => {
    const xsd = chain(...contents);
    expect(await warningsOf(xsd)).not.toEqual([]);
    expect(await failure(xsd, { ordered: [T(contents.length - 1)] })).toBe(message);
  });

  it.each<[string, readonly string[], string, readonly number[]]>([
    ["with two types", [KV, seq("k")], advice(1, 0), [0, 1]],
    ["with three types", [KV, seq("x"), seq("k")], advice(2, 0), [0, 2]],
    [
      "with an xs:any after the part",
      [KV_ANY, seq("k", many(seq("p", "q")))],
      advice(1, 0),
      [0, 1],
    ],
    [
      "with an xs:any in the extension",
      [seq(alt(alt("b", "c"), seq("a", "a")), "b+"), sequence(ANY)],
      advice(1, 0),
      [0, 1],
    ],
  ])("is given where it helps: %s", async (_label, contents, message, names) => {
    const xsd = chain(...contents);
    expect(await failure(xsd, { ordered: [T(contents.length - 1)] })).toBe(message);
    await expect(generateFrom(xsd, { ordered: names.map(T) })).resolves.toBeDefined();
  });

  it("is about the type that it does not help, when several are named", async () => {
    const xsd = schemaOf(
      seq("r"),
      `<xs:complexType name="B1">${many(seq("a", "b"))}</xs:complexType>
      ${extension("D", "B1", seq("c", "a"))}
      <xs:complexType name="B2">${K_ANY}</xs:complexType>
      ${extension("E", "B2", seq("z"))}`,
    );
    const [D, E] = ["{urn:t}D", "{urn:t}E"];
    const message = `ordered: the order of "${E}" cannot be kept, since that of its base type "{urn:t}B2" cannot: an xs:any is part of it`;
    expect(await failure(xsd, { ordered: [D, E] })).toBe(message);
    expect(await failure(xsd, { ordered: [E, D] })).toBe(message);
    expect(await failure(xsd, { ordered: [D] })).toBe(
      `ordered: "${D}" loses its order in its base type: name "{urn:t}B1"`,
    );
  });
});

describe("the types of published schemas", () => {
  it("orders the thresholds of a CategorizeType of SE 1.1", async () => {
    const xsd = schemaOf(seq("LookupValue", "Value", any(seq("Threshold", "Value"))));
    const document = "LookupValue Value Threshold Value Threshold Value";
    expect(await expectKept(xsd, [R], [document])).toBe("LookupValue items(Value|Threshold)");
  });

  it("orders pairs in an extension of an ISO type", async () => {
    const xsd = extending(
      seq("WGS84BoundingBox*", "Identifier", "BoundingBox*"),
      seq("Identifier"),
    );
    expect(await expectKept(xsd, [R], ["Identifier BoundingBox Identifier"])).toBe(
      "WGS84BoundingBox[]? items(Identifier|BoundingBox)",
    );
  });
});

describe("the path of an error", () => {
  it("has the index of the element among those with its name", async () => {
    const xsd = schemaOf(many(seq("k", `<xs:element name="n" type="xs:int"/>`)));
    const module = await moduleOf(xsd, { ordered: [R] });
    const parse = (content: string) =>
      module.fn("parseR")(`<r xmlns="urn:t">${content}</r>`, adapter);
    const pair = "<k>a</k><n>1</n>";
    expect(() => parse("<k>a</k><n>oops</n>")).toThrow('/r/n[0]: expected a number, got "oops"');
    expect(() => parse(`${pair.repeat(6)}<k>a</k><n>oops</n>`)).toThrow("/r/n[6]: expected");
  });
});

describe("the option", () => {
  it("is a list of names, and off by default", async () => {
    expectTypeOf<CodegenOptions["ordered"]>().toEqualTypeOf<readonly string[] | undefined>();
    const xsd = schemaOf(KV);
    expect(await generateFrom(xsd, { ordered: [], roundTrip: true })).toEqual(
      await generateFrom(xsd, { roundTrip: true }),
    );
  });
});

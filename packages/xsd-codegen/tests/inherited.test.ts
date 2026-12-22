/** Properties of an extension that clash with those of its base types, or read the same elements. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { extractModel, generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsd, loadSchemaSet } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd, type CodegenOptions, type CodegenStyle } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

const STYLES: readonly CodegenStyle[] = ["interface", "type", "class"];

const element = (name: string, occurs = ""): string =>
  `<xs:element name="${name}" type="xs:string" ${occurs}/>`;
const MANY = `minOccurs="0" maxOccurs="unbounded"`;
const sequence = (...particles: readonly string[]): string =>
  `<xs:sequence>${particles.join("")}</xs:sequence>`;
const choice = (...particles: readonly string[]): string =>
  `<xs:choice ${MANY}>${particles.join("")}</xs:choice>`;
const attribute = (name: string): string => `<xs:attribute name="${name}" type="xs:string"/>`;
const extension = (base: string, content: string): string =>
  `<xs:complexContent><xs:extension base="${base}">${content}</xs:extension></xs:complexContent>`;
const type = (name: string, content: string): string =>
  `<xs:complexType name="${name}">${content}</xs:complexType>`;

/** A root `r` of the last type; each type extends the one before it. */
function chain(contents: readonly string[], more = ""): string {
  const types = contents.map((content, index) =>
    type(`T${index}`, index === 0 ? content : extension(`T${index - 1}`, content)),
  );
  return schema(`${types.join("")}<xs:element name="r" type="T${contents.length - 1}"/>${more}`);
}

const schema = (content: string): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${content}</xs:schema>`;

const SUBSTITUTES = `<xs:element name="h" type="H"/><xs:element name="g" type="H" substitutionGroup="h"/>${type("H", sequence(element("v")))}`;
const HEAD = `<xs:element ref="h" minOccurs="0"/>`;

type Files = string | Readonly<Record<string, string>>;

const generate = (files: Files, options: CodegenOptions = {}) =>
  generateTypesFromXsd("main.xsd", {
    adapter,
    load: (location) => (typeof files === "string" ? files : (files[location] ?? "")),
    ...options,
  });

/** The declaration of a type, without comments. */
function declarationOf(code: string, name: string): string {
  const found = new RegExp(`export \\w+ ${name}\\b[^]*?\\n\\}|export \\w+ ${name}\\b.*`).exec(code);
  return (found?.[0] ?? "").replaceAll(/\s*\/\*\*[^]*?\*\//g, "").replaceAll(/\s+/g, " ");
}

/** Generates a parser, checks that everything compiles, and gives each document as written back. */
async function written(
  files: Files,
  documents: readonly string[],
  options: CodegenOptions = {},
): Promise<readonly string[]> {
  const { code } = await generate(files, options);
  const project = await createTestProject({ "model.ts": code });
  const parser = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(parser.diagnostics).toEqual([]);
  await project.write("model.xml.ts", parser.code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return documents.map((xml) =>
    String(module.fn("buildR")(module.fn("parseR")(xml, adapter), adapter)),
  );
}

const loadText = (text: string) => loadSchemaSet("main.xsd", { adapter, load: () => text });

describe.each(STYLES)(
  "the same element in a base type and its extension, with style %s",
  (style) => {
    it.each<[string, readonly string[], string, string?]>([
      ["a, then a", [sequence(element("a")), sequence(element("a"))], "<a>1</a><a>2</a>"],
      [
        "a, then b, a",
        [sequence(element("a")), sequence(element("b"), element("a"))],
        "<a>1</a><b>2</b><a>3</a>",
        "<a>1</a><a>3</a><b>2</b>",
      ],
      ["a*, then a", [sequence(element("a", MANY)), sequence(element("a"))], "<a>1</a><a>2</a>"],
      ["a, then a*", [sequence(element("a")), sequence(element("a", MANY))], "<a>1</a><a>2</a>"],
      [
        "a, then b, then a",
        [sequence(element("a")), sequence(element("b")), sequence(element("a"))],
        "<a>1</a><b>2</b><a>3</a>",
        "<a>1</a><a>3</a><b>2</b>",
      ],
      [
        "a, then a, then a",
        [sequence(element("a")), sequence(element("a")), sequence(element("a"))],
        "<a>1</a><a>2</a><a>3</a>",
      ],
    ])("is one array: %s", async (_label, contents, content, expected = content) => {
      expect(await written(chain(contents), [`<r>${content}</r>`], { style })).toEqual([
        `<r>${expected}</r>`,
      ]);
    });

    it("keeps attributes, wildcards and other elements of the base type", async () => {
      const any = `<xs:any namespace="##other" processContents="lax" minOccurs="0"/>`;
      const xsd = chain([
        sequence(element("a"), element("b"), any) + attribute("k"),
        sequence(element("a"), any) + attribute("l"),
      ]);
      const document = `<r k="1" l="2"><a>1</a><b>2</b><a>3</a></r>`;
      expect(await written(xsd, [document], { style })).toEqual([
        `<r k="1" l="2"><a>1</a><a>3</a><b>2</b></r>`,
      ]);
    });
  },
);

describe("the declaration of an extension", () => {
  it("has the base type's properties and no `extends` when a single value becomes an array", async () => {
    const { code } = await generate(
      chain([sequence(element("a"), element("z")), sequence(element("a"))]),
    );
    expect(declarationOf(code, "T1")).toBe(
      "export interface T1 { readonly a: readonly string[]; readonly z: string; }",
    );
  });

  it("extends the base type when the element is an array there", async () => {
    const { code } = await generate(
      chain([sequence(element("z"), element("a", MANY)), sequence(element("a"))]),
    );
    expect(declarationOf(code, "T1")).toBe(
      "export interface T1 extends T0 { readonly a: readonly string[]; }",
    );
  });

  it("counts the occurrences of both", async () => {
    const { code } = await generate(
      chain([
        sequence(element("a", `minOccurs="1" maxOccurs="2"`)),
        sequence(element("a", `minOccurs="2" maxOccurs="3"`)),
      ]),
    );
    expect(code).toMatch(/@minItems 3\s+\* @maxItems 5\s+\*\/\s+readonly a: readonly string\[\]/);
  });

  it("does not change when both have a wildcard for elements and one for attributes", async () => {
    const own = `<xs:any namespace="##other" minOccurs="0"/>`;
    const { code } = await generate(
      chain([
        `${sequence(own)}<xs:anyAttribute/>`,
        `${sequence(element("a"), own)}<xs:anyAttribute/>`,
      ]),
    );
    expect(declarationOf(code, "T1")).toBe(
      "export interface T1 extends T0 { readonly a: string; readonly content?: readonly XmlNode[]; readonly otherAttributes?: Readonly<Record<string, string>>; }",
    );
  });
});

describe("types without `extends`", () => {
  // The type R is RType in TypeScript, since the element r is R.
  const xsd = schema(
    type("B", sequence(element("a"))) +
      type("R", extension("B", sequence(element("a")) + attribute("k"))) +
      type("Q", extension("R", sequence(element("c")))) +
      `<xs:element name="h" type="B"/><xs:element name="g" type="R" substitutionGroup="h"/>` +
      `<xs:element name="r"><xs:complexType>${sequence(
        `<xs:element name="item" type="B" maxOccurs="9"/><xs:element ref="h" minOccurs="0" maxOccurs="9"/>`,
      )}</xs:complexType></xs:element>`,
  );
  const document = `<r xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><item><a>1</a></item><item k="1" xsi:type="R"><a>1</a><a>2</a></item><item xsi:type="Q"><a>1</a><a>2</a><c>3</c></item><h><a>1</a></h><g><a>1</a><a>2</a></g></r>`;

  it.each(STYLES)(
    "can still be chosen by xsi:type and substituted, with style %s",
    async (style) => {
      const { code } = await generate(xsd, { style });
      expect(code).toContain("item: readonly (BDefault | RTypeTyped | QTyped)[];");
      expect(code).toContain("h?: readonly (H | G)[];");
      expect(declarationOf(code, "RType")).toMatch(/^export \w+ RType (= )?\{/);
      expect(declarationOf(code, "Q")).toMatch(/extends RType|= RType &/);
      expect(await written(xsd, [document], { style })).toEqual([document]);
    },
  );
});

describe("other name clashes between a base type and its extension", () => {
  it.each(STYLES)("keeps same-named elements of two namespaces, with style %s", async (style) => {
    const files = {
      "main.xsd": `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:b="urn:b" targetNamespace="urn:r" elementFormDefault="qualified"><xs:import namespace="urn:b" schemaLocation="b.xsd"/><xs:element name="r"><xs:complexType>${extension("b:B", sequence(element("x")))}</xs:complexType></xs:element></xs:schema>`,
      "b.xsd": `<xs:schema xmlns:xs="${XSD_NAMESPACE}" targetNamespace="urn:b" elementFormDefault="qualified">${type("B", sequence(element("x")))}</xs:schema>`,
    };
    const [xml = ""] = await written(
      files,
      [`<r:r xmlns:r="urn:r" xmlns:b="urn:b"><b:x>1</b:x><r:x>2</r:x></r:r>`],
      { style },
    );
    expect(xml).toMatch(/<ns2:x>1<\/ns2:x><ns1:x>2<\/ns1:x>/);
    const { code } = await generate(files, { style });
    expect(code).toContain("xElement: string;");
  });

  it.each<[string, readonly string[], string, readonly string[]]>([
    [
      "an attribute and an element",
      [attribute("x"), sequence(element("x"))],
      `<r x="1"><x>2</x></r>`,
      ["T1 extends T0 { readonly xElement: string; }"],
    ],
    [
      "an element and an attribute",
      [sequence(element("x")), attribute("x")],
      `<r x="1"><x>2</x></r>`,
      ["T1 extends T0 { readonly xAttribute?: string; }"],
    ],
    [
      "two repeated choices",
      [choice(element("a"), element("b")), choice(element("c"), element("d"))],
      "<r><b>1</b><a>2</a><d>3</d><c>4</c></r>",
      ["T1 extends T0 { readonly itemsElement?: readonly (T1C | T1D)[]; }"],
    ],
    [
      "an attribute and elements over three types",
      [attribute("x"), sequence(element("x")), sequence(element("xElement"))],
      `<r x="1"><x>2</x><xElement>3</xElement></r>`,
      [
        "T1 extends T0 { readonly xElement: string; }",
        "T2 extends T1 { readonly xElementElement: string; }",
      ],
    ],
    [
      "an attribute and two elements",
      [attribute("x"), sequence(element("x"), element("xElement"))],
      `<r x="1"><x>2</x><xElement>3</xElement></r>`,
      ["T1 extends T0 { readonly xElement: string; readonly xElementElement: string; }"],
    ],
    [
      "an element called content and a wildcard",
      [
        sequence(element("content")),
        sequence(`<xs:any namespace="##other" processContents="lax" minOccurs="0"/>`),
      ],
      `<r><content>1</content><y:q xmlns:y="urn:y"/></r>`,
      ["T1 extends T0 { readonly contentNodes?: readonly XmlNode[]; }"],
    ],
  ])("gives the extension's property another name: %s", async (_label, contents, xml, declared) => {
    const { code } = await generate(chain(contents));
    for (const declaration of declared) {
      expect(declarationOf(code, declaration.slice(0, 2))).toBe(`export interface ${declaration}`);
    }
    for (const style of STYLES) {
      expect(await written(chain(contents), [xml], { style })).toEqual([xml]);
    }
  });
});

describe("repeated choices and substitution groups that share an element", () => {
  it.each(STYLES)("are one array across base types, with style %s", async (style) => {
    const xsd = chain([
      sequence(choice(element("a"), element("b")), element("z")),
      choice(element("a"), element("c")),
    ]);
    const { diagnostics } = await generate(xsd, { style });
    expect(diagnostics.map(({ message }) => message)).toEqual([
      'complexType "T1": the order of an element with more than one place in the content is not kept: "a"',
    ]);
    expect(
      await written(xsd, ["<r><b>1</b><a>2</a><z>3</z></r>", "<r><z>1</z><c>2</c><a>3</a></r>"], {
        style,
      }),
    ).toEqual(["<r><b>1</b><a>2</a><z>3</z></r>", "<r><c>2</c><a>3</a><z>1</z></r>"]);
  });

  it.each<[string, string]>([
    ["a base type and its extension", chain([sequence(HEAD), sequence(HEAD)], SUBSTITUTES)],
    ["one type", chain([sequence(HEAD, HEAD)], SUBSTITUTES)],
  ])("are one array for two references to a head in %s", async (_label, xsd) => {
    const { diagnostics } = await generate(xsd);
    expect(diagnostics).toEqual([]);
    const document = "<r><g><v>1</v></g><h><v>2</v></h></r>";
    for (const style of STYLES) {
      expect(await written(xsd, [document], { style })).toEqual([document]);
    }
  });

  it("are one array when one of them shares elements with two others", async () => {
    const xsd = chain([
      sequence(choice(element("a"), element("b")), element("z")),
      choice(element("c"), element("d")),
      choice(element("a"), element("c")),
    ]);
    const document = "<r><b>1</b><z>2</z><d>3</d><c>4</c><a>5</a></r>";
    expect(await written(xsd, [document])).toEqual([
      "<r><b>1</b><d>3</d><c>4</c><a>5</a><z>2</z></r>",
    ]);
  });
});

describe("round trips through generateXsd", () => {
  it.each<[string, string]>([
    ["a copied type", chain([sequence(element("a"), element("z")), sequence(element("a"))])],
    [
      "a copied type with attributes and wildcards",
      chain([
        `${sequence(element("a"), `<xs:any namespace="##other" processContents="lax"/>`)}${attribute("k")}<xs:anyAttribute namespace="##other" processContents="lax"/>`,
        `${sequence(element("a", MANY), element("b"))}${attribute("l")}`,
      ]),
    ],
    ["a redeclared array", chain([sequence(element("a", MANY)), sequence(element("a"))])],
    ["renamed properties", chain([attribute("x"), sequence(element("x"), element("xElement"))])],
    [
      "merged choices",
      chain([choice(element("a"), element("b")), choice(element("a"), element("c"))]),
    ],
    [
      "a choice, then one of its elements",
      chain([
        sequence(choice(element("a"), element("b")), element("z"), element("a", `default="1"`)),
      ]),
    ],
    [
      "a base type's choice, then one of its elements",
      chain([sequence(choice(element("a"), element("b")), element("z")), sequence(element("a"))]),
    ],
    [
      "a base type's element, then a choice with it",
      chain([sequence(element("a"), element("z")), choice(element("a"), element("b"))]),
    ],
    [
      "a copied type that is extended",
      chain([sequence(element("a")), sequence(element("a")), sequence(element("c"))]),
    ],
    [
      "a copied element type",
      schema(
        `${type("B", sequence(element("a")))}<xs:element name="r"><xs:complexType>${extension("B", sequence(element("a")))}</xs:complexType></xs:element>`,
      ),
    ],
  ])("writes the extension again: %s", async (_label, xsd) => {
    for (const style of STYLES) {
      const { code } = await generate(xsd, { style, roundTrip: true });
      const project = await createTestProject({ "model.ts": code });
      const { model, diagnostics } = project.withProgram(["model.ts"], (program) =>
        extractModel(program),
      );
      expect(diagnostics).toEqual([]);
      const result = generateXsd(model, { adapter });
      expect(result.diagnostics).toEqual([]);
      expect(components(await loadText(result.documents[0]?.xml ?? ""))).toEqual(
        components(await loadText(xsd)),
      );
    }
  });
});

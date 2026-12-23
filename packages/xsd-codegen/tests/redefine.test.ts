/** `xs:redefine`: a redefinition refers to what it replaces. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject, type LoadedModule } from "./helpers.js";

type Documents = Readonly<Record<string, string>>;

const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';

const schema = (content: string, attributes = ""): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" ${attributes}>${content}</xs:schema>`;

const attributes = (...names: readonly string[]): string =>
  names.map((name) => `<xs:attribute name="${name}"/>`).join("");

const element = (name: string, type = "xs:string"): string =>
  `<xs:element name="${name}" type="${type}" minOccurs="0"/>`;

const complexType = (name: string, content: string): string =>
  `<xs:complexType name="${name}">${content}</xs:complexType>`;

const derived = (
  how: "extension" | "restriction",
  base: string,
  content: string,
  of = "complexContent",
): string => `<xs:${of}><xs:${how} base="${base}">${content}</xs:${how}></xs:${of}>`;

const redefine = (content: string, location = "base.xsd"): string =>
  `<xs:redefine schemaLocation="${location}">${content}</xs:redefine>`;

/** The element `g`, with a content of its own or of a type. */
const g = (content: string): string =>
  `<xs:element name="g"><xs:complexType>${content}</xs:complexType></xs:element>`;
const gOf = (type: string): string => `<xs:element name="g" type="${type}"/>`;

const T = complexType("T", attributes("x"));
const extendedT = (...names: readonly string[]): string =>
  complexType("T", derived("extension", "T", attributes(...names)));

interface Generated {
  readonly code: string;
  readonly warnings: readonly string[];
  readonly parser: LoadedModule;
}

/** Types and a parser that compile. */
async function generated(documents: Documents): Promise<Generated> {
  const { code, diagnostics } = await generateTypesFromXsd("main.xsd", {
    adapter,
    load: (location) => {
      const text = documents[location];
      if (text === undefined) {
        throw new Error("no such file");
      }
      return text;
    },
  });
  const project = await createTestProject({ "model.ts": code });
  const { code: xml, diagnostics: problems } = generate({
    files: [project.file("model.ts")],
    outFile: project.file("model.xml.ts"),
    compilerOptions: STRICT_OPTIONS,
  });
  expect(problems).toEqual([]);
  await project.write("model.xml.ts", xml);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  return {
    code,
    warnings: diagnostics.map(({ message }) => message),
    parser: await project.load("model.xml.ts"),
  };
}

/** The schema that `generateXsd` writes from the types, in one document. */
async function writtenBack(documents: Documents): Promise<string> {
  const { code } = await generateTypesFromXsd("main.xsd", {
    adapter,
    load: (location) => documents[location] ?? "",
    roundTrip: true,
  });
  const project = await createTestProject({ "model.ts": code });
  const result = generateXsdFromFiles({
    files: [project.file("model.ts")],
    adapter,
    compilerOptions: STRICT_OPTIONS,
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.documents).toHaveLength(1);
  return result.documents[0]?.xml ?? "";
}

/** Reads a document and writes it back; nothing may be left out. */
function rewritten({ parser }: Generated, xml: string): unknown {
  const reports: unknown[] = [];
  const value = parser.fn("parseG")(xml, adapter, {
    onReport: (report: unknown) => reports.push(report),
  });
  expect(reports).toEqual([]);
  return parser.fn("buildG")(value, adapter);
}

const declarations = (code: string): string[] =>
  [...code.matchAll(/^export (?:interface|type) (\w+(?: extends \w+)?)/gm)].map(
    ([, name]) => name ?? "",
  );

const B = complexType("B", attributes("b"));
const TofB = complexType("T", derived("extension", "B", attributes("x")));
const HAS_B = g(`<xs:sequence>${element("i", "B")}</xs:sequence>`);

/** For each case: the schemas, and documents that they allow. */
const CASES: Readonly<
  Record<string, { readonly documents: Documents; readonly xml: readonly string[] }>
> = {
  "an attribute group": {
    documents: {
      "base.xsd": schema(`<xs:attributeGroup name="a">${attributes("one")}</xs:attributeGroup>`),
      "main.xsd": schema(
        `${redefine(
          `<xs:attributeGroup name="a"><xs:attributeGroup ref="a"/>${attributes("two")}</xs:attributeGroup>`,
        )}${g('<xs:attributeGroup ref="a"/>')}`,
      ),
    },
    xml: ['<g one="1" two="2"/>'],
  },
  "a group": {
    documents: {
      "base.xsd": schema(
        `<xs:group name="a"><xs:sequence>${element("one")}</xs:sequence></xs:group>`,
      ),
      "main.xsd": schema(
        `${redefine(
          `<xs:group name="a"><xs:sequence>
             <xs:sequence><xs:group ref="a"/></xs:sequence>${element("two")}
           </xs:sequence></xs:group>`,
        )}${g('<xs:group ref="a"/>')}`,
      ),
    },
    xml: ["<g><one>1</one><two>2</two></g>"],
  },
  "an extension of a complex type": {
    documents: {
      "base.xsd": schema(T),
      "main.xsd": schema(`${redefine(extendedT("y"))}${gOf("T")}`),
    },
    xml: ['<g x="1" y="2"/>'],
  },
  "a restriction of a complex type": {
    documents: {
      "base.xsd": schema(
        complexType(
          "T",
          `<xs:sequence>${element("e")}${element("f")}</xs:sequence>${attributes("x", "z")}`,
        ),
      ),
      "main.xsd": schema(
        `${redefine(
          complexType(
            "T",
            derived(
              "restriction",
              "T",
              `<xs:sequence>${element("e")}</xs:sequence><xs:attribute name="z" use="required"/>`,
            ),
          ),
        )}${gOf("T")}`,
      ),
    },
    xml: ['<g z="2" x="1"><e>a</e></g>'],
  },
  "a restriction of simple content": {
    documents: {
      "base.xsd": schema(
        complexType("T", derived("extension", "xs:string", attributes("x"), "simpleContent")),
      ),
      "main.xsd": schema(
        `${redefine(
          complexType(
            "T",
            derived("restriction", "T", '<xs:maxLength value="5"/>', "simpleContent"),
          ),
        )}${gOf("T")}`,
      ),
    },
    xml: ['<g x="1">abc</g>'],
  },
  "a simple type": {
    documents: {
      "base.xsd": schema(
        `<xs:simpleType name="S"><xs:restriction base="xs:string">
           <xs:enumeration value="aa"/><xs:enumeration value="b"/>
         </xs:restriction></xs:simpleType>`,
      ),
      "main.xsd": schema(
        `${redefine(
          '<xs:simpleType name="S"><xs:restriction base="S"><xs:maxLength value="2"/></xs:restriction></xs:simpleType>',
        )}${g('<xs:attribute name="s" type="S"/>')}`,
      ),
    },
    xml: ['<g s="aa"/>'],
  },
  "elements of the type, in the redefinition and in the original": {
    documents: {
      "base.xsd": schema(
        complexType("T", `<xs:sequence>${element("o", "T")}</xs:sequence>${attributes("x")}`),
      ),
      "main.xsd": schema(
        `${redefine(
          complexType(
            "T",
            derived(
              "extension",
              "T",
              `<xs:sequence>${element("d", "T")}</xs:sequence>${attributes("y")}`,
            ),
          ),
        )}${gOf("T")}`,
      ),
    },
    xml: ['<g><o x="1" y="2"/><d x="3" y="4"/></g>'],
  },
  "types of the redefined schema that use the type": {
    documents: {
      "base.xsd": schema(T + complexType("U", derived("extension", "T", attributes("u")))),
      "main.xsd": schema(
        `${redefine(extendedT("y"))}${g(`<xs:sequence>${element("i", "T")}</xs:sequence>`)}`,
      ),
    },
    xml: [`<g ${XSI}><i x="1" y="2"/></g>`, `<g ${XSI}><i x="1" y="2" u="3" xsi:type="U"/></g>`],
  },
  "an extension, where the base of the original is expected": {
    documents: {
      "base.xsd": schema(B + TofB),
      "main.xsd": schema(redefine(extendedT("y")) + HAS_B),
    },
    xml: [`<g ${XSI}><i b="1" x="2" y="3" xsi:type="T"/></g>`, `<g ${XSI}><i b="1"/></g>`],
  },
  "a restriction, where the base of the original is expected": {
    documents: {
      "base.xsd": schema(B + TofB),
      "main.xsd": schema(
        redefine(
          complexType("T", derived("restriction", "T", '<xs:attribute name="x" use="required"/>')),
        ) + HAS_B,
      ),
    },
    xml: [`<g ${XSI}><i x="2" b="1" xsi:type="T"/></g>`],
  },
  "a redefinition of a redefinition": {
    documents: {
      "base.xsd": schema(T),
      "a.xsd": schema(redefine(extendedT("y"))),
      "main.xsd": schema(`${redefine(extendedT("z"), "a.xsd")}${gOf("T")}`),
    },
    xml: ['<g x="1" y="2" z="3"/>'],
  },
  "a schema without a target namespace": {
    documents: {
      "base.xsd": schema(T),
      "main.xsd": schema(
        `${redefine(complexType("T", derived("extension", "t:T", attributes("y"))))}${gOf("t:T")}`,
        'targetNamespace="urn:t" xmlns:t="urn:t"',
      ),
    },
    xml: ['<t:g xmlns:t="urn:t" x="1" y="2"/>'],
  },
};

describe.each(Object.entries(CASES))("%s", (_name, { documents, xml }) => {
  it("keeps what the original has", async () => {
    const result = await generated(documents);
    expect(result.warnings).toEqual([]);
    for (const text of xml) {
      expect(rewritten(result, text)).toBe(text);
    }
  });

  it("is written back as ordinary components that say the same", async () => {
    const written = await writtenBack(documents);
    expect(written).not.toContain("redefine");
    const result = await generated({ "main.xsd": written });
    for (const text of xml) {
      const value = result.parser.fn("parseG")(text, adapter);
      const original = (await generated(documents)).parser.fn("parseG")(text, adapter);
      expect(value).toEqual(original);
      rewritten(result, text);
    }
  });
});

describe("the type that an original becomes", () => {
  const documents = {
    "base.xsd": schema(B + TofB),
    "main.xsd": schema(redefine(extendedT("y")) + HAS_B),
  };

  it("is extended by the redefinition", async () => {
    const { code } = await generated(documents);
    expect(declarations(code)).toEqual(
      expect.arrayContaining(["T extends TOriginal", "TOriginal extends B"]),
    );
  });

  it("is not there for a simple type or a group", async () => {
    for (const name of ["a simple type", "a group", "an attribute group"]) {
      const { code } = await generated(CASES[name]?.documents ?? {});
      expect(code).not.toContain("Original");
    }
  });

  it("cannot be named by xsi:type, also in the schema that is written", async () => {
    const xml = `<g ${XSI}><i b="1" x="2" xsi:type="TOriginal"/></g>`;
    const written = await writtenBack(documents);
    expect(written).toContain('<xs:complexType name="TOriginal" abstract="true">');
    for (const schemas of [documents, { "main.xsd": written }]) {
      const { parser } = await generated(schemas);
      expect(() => parser.fn("parseG")(xml, adapter)).toThrow('unknown xsi:type "TOriginal"');
    }
  });

  it("gets another name when a type of the schema has it", async () => {
    const { code } = await generated({
      "base.xsd": schema(T + complexType("TOriginal", attributes("q"))),
      "main.xsd": schema(
        `${redefine(extendedT("y"))}${gOf("T")}<xs:element name="h" type="TOriginal"/>`,
      ),
    });
    expect(declarations(code)).toEqual(
      expect.arrayContaining(["T extends TOriginal2", "H extends TOriginal"]),
    );
    expect(code).toMatch(/interface TOriginal \{[^}]* q\?/);
  });

  it("gets another name when an inline type has it", async () => {
    const { code } = await generated({
      "base.xsd": schema(T),
      "main.xsd": schema(
        `${redefine(
          complexType(
            "T",
            derived(
              "extension",
              "T",
              `<xs:sequence><xs:element name="original">${complexType("", attributes("k")).replace(' name=""', "")}</xs:element></xs:sequence>`,
            ),
          ),
        )}${gOf("T")}`,
      ),
    });
    expect(code).toMatch(/interface TOriginal \{[^}]* k\?/);
    expect(declarations(code)).toContain("T extends TOriginalType");
  });
});

describe("a redefinition without an original", () => {
  it.each<[string, Documents]>([
    ["is not in the schema", { "base.xsd": schema("") }],
    ["is in a schema that cannot be loaded", {}],
  ])("has only what it adds, when it %s", async (_name, base) => {
    const result = await generated({
      ...base,
      "main.xsd": schema(
        `${redefine(
          `${extendedT("y")}
           <xs:attributeGroup name="a"><xs:attributeGroup ref="a"/>${attributes("two")}</xs:attributeGroup>
           <xs:group name="c"><xs:sequence><xs:group ref="c"/>${element("e")}</xs:sequence></xs:group>
           <xs:simpleType name="S"><xs:restriction base="S"><xs:maxLength value="2"/></xs:restriction></xs:simpleType>`,
        )}${g(
          `<xs:sequence>${element("t", "T")}<xs:group ref="c"/></xs:sequence>
           <xs:attribute name="s" type="S"/><xs:attributeGroup ref="a"/>`,
        )}`,
      ),
    });
    expect(result.warnings).toContain('Redefined type "T" is not in "base.xsd"');
    const xml = '<g s="ab" two="2"><t y="1"/><e>e</e></g>';
    expect(rewritten(result, xml)).toBe(xml);
  });

  it("keeps the text of simple content", async () => {
    const result = await generated({
      "base.xsd": schema(""),
      "main.xsd": schema(
        `${redefine(
          complexType("T", derived("extension", "T", attributes("y"), "simpleContent")),
        )}${gOf("T")}`,
      ),
    });
    expect(rewritten(result, '<g y="1">text</g>')).toBe('<g y="1">text</g>');
  });
});

it("uses the last of two redefinitions of the same original", async () => {
  const result = await generated({
    "base.xsd": schema(T),
    "a.xsd": schema(redefine(extendedT("a"))),
    "b.xsd": schema(redefine(extendedT("b"))),
    "main.xsd": schema(
      `<xs:include schemaLocation="a.xsd"/><xs:include schemaLocation="b.xsd"/>${gOf("T")}`,
    ),
  });
  expect(result.warnings).toEqual([expect.stringContaining('redefined here and in "a.xsd"')]);
  expect(rewritten(result, '<g x="1" b="2"/>')).toBe('<g x="1" b="2"/>');
  expect(result.code).not.toMatch(/ a\?/);
});

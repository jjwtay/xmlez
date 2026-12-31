/** The `xmlDefaults` option: what a parser fills in for required elements and attributes. */

import type { XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles } from "@xmlez/xsd";
import { describe, expect, expectTypeOf, it } from "vitest";

import { type CodegenOptions, type CodegenStyle, generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { createTestProject } from "./helpers.js";

type Defaults = NonNullable<CodegenOptions["xmlDefaults"]>;

const STYLES: readonly CodegenStyle[] = ["interface", "type", "class"];

const generate = (
  schemas: string | Readonly<Record<string, string>>,
  xmlDefaults: Defaults = {},
  options: CodegenOptions = {},
) =>
  generateTypesFromXsd("main.xsd", {
    adapter,
    load: (location) => (typeof schemas === "string" ? schemas : (schemas[location] ?? "")),
    xmlDefaults,
    ...options,
  });

const schema = (content: string, attributes = ""): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns="urn:example" targetNamespace="urn:example" elementFormDefault="qualified" ${attributes}>${content}</xs:schema>`;

const type = (name: string, content: string): string =>
  `<xs:complexType name="${name}">${content}</xs:complexType>`;
const sequence = (content: string): string => `<xs:sequence>${content}</xs:sequence>`;
const element = (name: string, xsdType: string, more = ""): string =>
  `<xs:element name="${name}" type="${xsdType}" ${more}/>`;
const derived = (kind: "extension" | "restriction", base: string, content: string): string =>
  `<xs:complexContent><xs:${kind} base="${base}">${content}</xs:${kind}></xs:complexContent>`;

const CONTACT = type("Contact", sequence(element("phone", "xs:string", 'minOccurs="0"')));
const PROVIDER = type(
  "Provider",
  `${sequence(element("name", "xs:string") + element("contact", "Contact"))}<xs:attribute name="id" type="xs:string" use="required"/>`,
);
const SERVICE = `<xs:element name="service"><xs:complexType>${sequence(
  element("provider", "Provider", 'minOccurs="0"'),
)}</xs:complexType></xs:element>`;
const EXAMPLE = schema(SERVICE + PROVIDER + CONTACT);

/** The default of each property that has one, as `Type.property`. */
function defaultsIn(code: string): Readonly<Record<string, string>> {
  const found: Record<string, string> = {};
  let owner = "";
  let tag: string | undefined;
  for (const line of code.split("\n")) {
    owner = /^export (?:interface|type|class) (\w+)/.exec(line)?.[1] ?? owner;
    tag = /@xmlDefault (.*?)(?: \*\/)?$/.exec(line)?.[1] ?? tag;
    const property = /^ {2}(?:declare )?readonly (\w+)/.exec(line)?.[1];
    if (property !== undefined && tag !== undefined) {
      found[`${owner}.${property}`] = tag;
      tag = undefined;
    }
  }
  return found;
}

async function parserOf(code: string, root: string) {
  const project = await createTestProject({ "model.ts": code });
  const parser = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(parser.diagnostics).toEqual([]);
  await project.write("model.xml.ts", parser.code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return (xml: string) => {
    const reports: string[] = [];
    const value = module.fn(`parse${root}`)(xml, adapter, {
      errors: "report",
      onReport: ({ reason, path }: XmlReadReport) => reports.push(`${reason} ${path}`),
    });
    return { written: String(module.fn(`build${root}`)(value, adapter)), value, reports };
  };
}

/** The schema that `roundTrip` writes back. */
async function written(defaults: Defaults) {
  const { code } = await generate(EXAMPLE, defaults, { roundTrip: true });
  const project = await createTestProject({ "model.ts": code });
  return generateXsdFromFiles({ files: [project.file("model.ts")], adapter });
}

describe("xmlDefaults", () => {
  const DEFAULTS = {
    "{urn:example}Provider/contact": {},
    "{urn:example}Provider/name": "",
    "{urn:example}Provider/@id": "none",
  };

  it.each(STYLES)("writes the tag, which the parser uses, with style %s", async (style) => {
    const { code, diagnostics } = await generate(EXAMPLE, DEFAULTS, { style });
    expect(diagnostics).toEqual([]);
    expect(defaultsIn(code)).toEqual({
      "Provider.id": '"none"',
      "Provider.name": '""',
      "Provider.contact": "{}",
    });
    const read = await parserOf(code, "Service");
    expect(read('<service xmlns="urn:example"><provider/></service>')).toMatchObject({
      value: { provider: { id: "none", name: "", contact: {} } },
      reports: [
        "defaultUsed /service/provider/@id",
        "defaultUsed /service/provider/name",
        "defaultUsed /service/provider/contact",
      ],
    });
  });

  it("changes nothing else", async () => {
    const { code: plain } = await generateTypesFromXsd("main.xsd", {
      adapter,
      load: () => EXAMPLE,
    });
    const { code } = await generate(EXAMPLE, { "{urn:example}Provider/contact": {} });
    expect((await generate(EXAMPLE)).code).toBe(plain);
    expect(plain).not.toContain("xmlDefault");
    expect(code.replace("  /** @xmlDefault {} */\n", "")).toBe(plain);
  });

  it("writes the tag with jsonSchema: false too", async () => {
    const { code } = await generate(EXAMPLE, DEFAULTS, { jsonSchema: false });
    expect(Object.keys(defaultsIn(code))).toHaveLength(3);
  });

  it("does not change the schema that is written with roundTrip", async () => {
    expect(await written(DEFAULTS)).toEqual(await written({}));
  });

  it("stands for the type of a global element that has its own", async () => {
    const own = schema(
      `<xs:element name="root"><xs:complexType>${sequence(element("a", "xs:string"))}</xs:complexType></xs:element>
      <xs:element name="same" substitutionGroup="root"/>`,
    );
    const { code } = await generate(own, { "{urn:example}root/a": "x" });
    expect(defaultsIn(code)).toEqual({ "Root.a": '"x"', "Same.a": '"x"' });
  });

  it("names types, elements and attributes without a namespace without braces", async () => {
    const plain = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${type(
      "Service",
      `${sequence(element("Title", "xs:string"))}<xs:attribute name="v" type="xs:int" use="required"/>`,
    )}</xs:schema>`;
    const { code } = await generate(plain, { "Service/Title": "t", "Service/@v": 1 });
    expect(defaultsIn(code)).toEqual({ "Service.v": "1", "Service.Title": '"t"' });
  });

  it("names an attribute in a namespace, and xml:lang", async () => {
    const schemas = {
      "main.xsd": schema(
        `<xs:import namespace="urn:other" schemaLocation="other.xsd"/>
        ${type(
          "T",
          `<xs:attribute ref="o:a" use="required"/><xs:attribute ref="xml:lang" use="required"/>`,
        )}`,
        'xmlns:o="urn:other"',
      ),
      "other.xsd": `<xs:schema xmlns:xs="${XSD_NAMESPACE}" targetNamespace="urn:other"><xs:attribute name="a" type="xs:string"/></xs:schema>`,
    };
    const expected = { "T.a": '"x"', "T.lang": '"en"' };
    const byName = { "{urn:example}T/@a": "x", "{urn:example}T/@xml:lang": "en" };
    expect(defaultsIn((await generate(schemas, byName)).code)).toEqual(expected);
    const byNamespace = {
      "{urn:example}T/@{urn:other}a": "x",
      "{urn:example}T/@{http://www.w3.org/XML/1998/namespace}lang": "en",
    };
    expect(defaultsIn((await generate(schemas, byNamespace)).code)).toEqual(expected);
  });

  it("can name an element that can be nil, and an enumeration", async () => {
    const { code } = await generate(
      schema(
        type("C", '<xs:attribute name="n" type="xs:string"/>') +
          type(
            "T",
            sequence(
              `${element("a", "C", 'nillable="true"')}${element("b", "C", 'nillable="true"')}<xs:element name="c"><xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="x"/><xs:enumeration value="y"/></xs:restriction></xs:simpleType></xs:element>`,
            ),
          ),
      ),
      {
        "{urn:example}T/a": null,
        "{urn:example}T/b": { nil: true, n: "1" },
        "{urn:example}T/c": "y",
      },
      { nilAttributes: "keep" },
    );
    expect(defaultsIn(code)).toEqual({
      "T.a": "null",
      "T.b": '{"nil":true,"n":"1"}',
      "T.c": '"y"',
    });
    expect(code).toContain("readonly b: C | CNil;");
  });

  it("can name a list, which is one value", async () => {
    const { code } = await generate(
      schema(
        `<xs:element name="root" type="T"/>
        <xs:simpleType name="Named"><xs:list itemType="xs:int"/></xs:simpleType>
        ${type(
          "T",
          `${sequence(`<xs:element name="inline"><xs:simpleType><xs:list itemType="xs:int"/></xs:simpleType></xs:element>${element("named", "Named")}` + element("tokens", "xs:NMTOKENS"))}<xs:attribute name="ids" type="xs:IDREFS" use="required"/>`,
        )}`,
      ),
      {
        "{urn:example}T/inline": [1, 2],
        "{urn:example}T/named": [],
        "{urn:example}T/tokens": ["a"],
        "{urn:example}T/@ids": ["b", "c"],
      },
    );
    const read = await parserOf(code, "Root");
    expect(read('<root xmlns="urn:example"/>').value).toMatchObject({
      inline: [1, 2],
      named: [],
      tokens: ["a"],
      ids: ["b", "c"],
    });
  });

  it("gives the attribute of a nil element the default of the type's", async () => {
    const { code } = await generate(
      schema(
        type("C", '<xs:attribute name="n" type="xs:string" use="required"/>') +
          type("T", sequence(element("a", "C", 'nillable="true"'))),
      ),
      { "{urn:example}C/@n": "none" },
      { nilAttributes: "keep" },
    );
    expect(defaultsIn(code)).toEqual({ "C.n": '"none"', "CNil.n": '"none"' });
  });

  it("has a type", () => {
    expectTypeOf<CodegenOptions["xmlDefaults"]>().toEqualTypeOf<
      Readonly<Record<string, unknown>> | undefined
    >();
  });
});

describe("the text of a default", () => {
  const STRINGS = [
    " @xmlIgnore",
    "{@link x}",
    "a */ b",
    "a\u00a0@xmlIgnore",
    "a\u200b@xmlIgnore",
    "```",
    "`````` and @a",
    "\u2028 * @xmlIgnore",
    'quotes " and \\ and \\u0040',
    "\n\t",
  ];

  it("is read back unchanged, with other tags after it", async () => {
    const names = STRINGS.map((_, index) => `e${index}`);
    const { code } = await generate(
      schema(
        `<xs:element name="root" type="T"/>${type(
          "T",
          sequence(
            names
              .map(
                (name) =>
                  `<xs:element name="${name}"><xs:simpleType><xs:restriction base="xs:string"><xs:maxLength value="99"/></xs:restriction></xs:simpleType></xs:element>`,
              )
              .join(""),
          ),
        )}`,
      ),
      Object.fromEntries(names.map((name, index) => [`{urn:example}T/${name}`, STRINGS[index]])),
    );
    expect(code.split("@maxLength 99")).toHaveLength(STRINGS.length + 1);
    const read = await parserOf(code, "Root");
    expect(read('<root xmlns="urn:example"/>')).toMatchObject({
      value: Object.fromEntries(names.map((name, index) => [name, STRINGS[index]])),
      reports: names.map((name) => `defaultUsed /root/${name}`),
    });
  });

  it("keeps every digit of a bigint", async () => {
    const { code } = await generate(
      schema(type("T", sequence(element("a", "xs:integer")))),
      { "{urn:example}T/a": 9007199254740993n },
      { numbers: "exact" },
    );
    expect(defaultsIn(code)).toEqual({ "T.a": "9007199254740993" });
  });

  it.each([
    ["undefined", undefined],
    ["a function", () => 1],
    ["a bigint in an object", { a: 1n }],
    ["a number that JSON does not have", { a: Number.NaN }],
  ])("is an error for %s", async (_label, value) => {
    await expect(generate(EXAMPLE, { "{urn:example}Provider/contact": value })).rejects.toThrow(
      'xmlDefaults: the default of "{urn:example}Provider/contact" is not JSON',
    );
  });
});

describe("inherited elements and attributes", () => {
  const BASE = type(
    "Base",
    `${sequence(element("a", "Contact") + element("c", "Contact"))}<xs:attribute name="id" type="xs:string" use="required"/>`,
  );
  const NAMES = {
    "{urn:example}Base/a": {},
    "{urn:example}Base/c": {},
    "{urn:example}Base/@id": "",
  };

  it("have the default of the type that declares them", async () => {
    const { code } = await generate(
      schema(
        `<xs:element name="ext" type="Ext"/>${CONTACT}${BASE}${type(
          "Ext",
          derived("extension", "Base", sequence(element("b", "xs:string", 'minOccurs="0"'))),
        )}`,
      ),
      NAMES,
    );
    expect(Object.keys(defaultsIn(code))).toEqual(["Base.id", "Base.a", "Base.c"]);
    const read = await parserOf(code, "Ext");
    expect(read('<ext xmlns="urn:example"/>')).toMatchObject({
      value: { id: "", a: {}, c: {} },
    });
  });

  it("have it in a copy, where the property is still for one required element", async () => {
    // The schema of gml-ts, from its answer in #115, with another element and an attribute.
    const { code, diagnostics } = await generate(
      schema(
        `${CONTACT}${BASE}${type(
          "Ext",
          derived(
            "extension",
            "Base",
            sequence(element("b", "xs:string") + element("a", "Contact")),
          ),
        )}${type("More", derived("extension", "Ext", sequence(element("b", "xs:string"))))}`,
      ),
      NAMES,
    );
    expect(diagnostics.map(({ message }) => message)).toEqual([
      'complexType "Ext": the order of an element with more than one place in the content is not kept: "a"',
    ]);
    expect(code).toMatch(/interface Ext \{[^}]*readonly a: readonly Contact\[\];/);
    expect(defaultsIn(code)).toEqual({
      "Base.id": '""',
      "Base.a": "{}",
      "Base.c": "{}",
      "Ext.id": '""',
      "Ext.c": "{}",
      "More.id": '""',
      "More.c": "{}",
    });
  });

  it("do not have it in a restriction, which is named itself", async () => {
    const restricted = schema(
      `${CONTACT}${BASE}${type(
        "Less",
        derived("restriction", "Base", sequence(element("a", "Contact") + element("c", "Contact"))),
      )}`,
    );
    expect(Object.keys(defaultsIn((await generate(restricted, NAMES)).code))).toEqual([
      "Base.id",
      "Base.a",
      "Base.c",
    ]);
    const { code } = await generate(restricted, {
      "{urn:example}Less/a": {},
      "{urn:example}Less/@id": "",
    });
    expect(Object.keys(defaultsIn(code))).toEqual(["Less.id", "Less.a"]);
  });

  it("are named by a type that xs:redefine extends, also for what it had before", async () => {
    const schemas = {
      "main.xsd": schema(
        `<xs:redefine schemaLocation="old.xsd">${type(
          "Base",
          derived("extension", "Base", sequence(element("b", "xs:string"))),
        )}</xs:redefine>`,
      ),
      "old.xsd": schema(CONTACT + BASE),
    };
    const { code } = await generate(schemas, {
      "{urn:example}Base/a": {},
      "{urn:example}Base/b": "",
    });
    expect(defaultsIn(code)).toEqual({ "BaseOriginal.a": "{}", "Base.b": '""' });
  });
});

describe("a wrong name in xmlDefaults", () => {
  const WRONG = schema(
    `<xs:import namespace="urn:other" schemaLocation="other.xsd"/>
    <xs:element name="typed" type="Provider"/>
    <xs:element name="abstract" abstract="true"/>
    <xs:element name="one" type="Contact" substitutionGroup="abstract"/>
    <xs:element name="two" type="Contact" substitutionGroup="abstract"/>
    ${CONTACT}${PROVIDER}
    ${type("Extended", derived("extension", "Provider", sequence(element("more", "xs:string"))))}
    ${type("Copied", derived("extension", "Provider", sequence(element("contact", "Contact"))))}
    <xs:simpleType name="Simple"><xs:restriction base="xs:string"/></xs:simpleType>
    ${type(
      "Many",
      `${sequence(
        `${element("optional", "xs:string", 'minOccurs="0"')}${element("repeated", "xs:string", 'maxOccurs="2"')}${element("provider", "Provider")}<xs:element ref="abstract"/>${element("both", "xs:string")}<xs:element ref="o:both"/>`,
      )}<xs:attribute name="maybe" type="xs:string"/>`,
    )}
    ${type("Choice", '<xs:choice maxOccurs="9"><xs:element name="x" type="Contact"/><xs:element name="y" type="Contact"/></xs:choice>')}`,
    'xmlns:o="urn:other"',
  );
  const schemas = {
    "main.xsd": WRONG,
    "other.xsd": `<xs:schema xmlns:xs="${XSD_NAMESPACE}" targetNamespace="urn:other"><xs:element name="both" type="xs:string"/></xs:schema>`,
  };

  it.each([
    [
      "Provider",
      '"{urn:example}Provider" does not name a type and its element or attribute, as in "{namespace}Type/element" or "{namespace}Type/@attribute"',
    ],
    ["None/a", 'the schema has no type "{urn:example}None"'],
    ["Simple/a", 'the type "{urn:example}Simple" has no element "a"'],
    [
      "typed/name",
      'element "{urn:example}typed" has no type of its own; name its type "{urn:example}Provider"',
    ],
    ["Provider/none", 'the type "{urn:example}Provider" has no element "none"'],
    ["Provider/@name", 'the type "{urn:example}Provider" has no attribute "name"'],
    ["Provider/id", 'the type "{urn:example}Provider" has no element "id"'],
    ["Provider/{urn:none}name", 'the type "{urn:example}Provider" has no element "{urn:none}name"'],
    [
      "Extended/name",
      '"{urn:example}Extended/name" is declared by its base type: name "{urn:example}Provider/name"',
    ],
    [
      "Extended/@id",
      '"{urn:example}Extended/@id" is declared by its base type: name "{urn:example}Provider/@id"',
    ],
    [
      "Copied/name",
      '"{urn:example}Copied/name" is declared by its base type: name "{urn:example}Provider/name"',
    ],
    ["Copied/contact", '"{urn:example}Copied/contact" is repeated'],
    ["Many/optional", '"{urn:example}Many/optional" is optional'],
    ["Many/@maybe", '"{urn:example}Many/@maybe" is optional'],
    ["Many/repeated", '"{urn:example}Many/repeated" is repeated'],
    ["Many/provider", '"{urn:example}Many/provider" is a union of object types'],
    ["Many/one", '"{urn:example}Many/one" is a union of object types'],
    ["Many/abstract", '"{urn:example}Many/abstract" is a union of object types'],
    ["Choice/x", '"{urn:example}Choice/x" is repeated'],
    [
      "Many/both",
      '"{urn:example}Many/both" names two elements: name "{urn:example}Many/{urn:example}both" or "{urn:example}Many/{urn:other}both"',
    ],
  ])("is an error: %s", async (name, message) => {
    await expect(generate(schemas, { [`{urn:example}${name}`]: "" })).rejects.toThrow(
      `xmlDefaults: ${message}`,
    );
  });

  it("can tell two elements apart by their namespaces", async () => {
    const { code } = await generate(schemas, {
      "{urn:example}Many/{urn:other}both": "other",
      "{urn:example}Many/{urn:example}both": "own",
    });
    expect(defaultsIn(code)).toEqual({ "Many.both": '"own"', "Many.bothElement": '"other"' });
  });

  it("can name the one that is in no namespace", async () => {
    const both = schema(
      `<xs:element name="both" type="xs:string"/>${type(
        "T",
        sequence(`${element("both", "xs:string")}<xs:element ref="both"/>`),
      )}`,
    ).replace('elementFormDefault="qualified"', "");
    await expect(generate(both, { "{urn:example}T/both": "" })).rejects.toThrow(
      '"{urn:example}T/both" names two elements: name "{urn:example}T/{}both" or "{urn:example}T/{urn:example}both"',
    );
    const { code } = await generate(both, { "{urn:example}T/{}both": "none" });
    expect(defaultsIn(code)).toEqual({ "T.both": '"none"' });
  });

  it("can be an element that ordered puts in an array", async () => {
    const pairs = schema(
      `${CONTACT}${type(
        "Pairs",
        sequence(
          `${element("first", "Contact")}<xs:sequence maxOccurs="unbounded">${element("k", "Contact")}${element("v", "Contact")}</xs:sequence>`,
        ),
      )}`,
    );
    const ordered = { ordered: ["{urn:example}Pairs"] };
    const { code } = await generate(pairs, { "{urn:example}Pairs/first": {} }, ordered);
    expect(defaultsIn(code)).toEqual({ "Pairs.first": "{}" });
    await expect(generate(pairs, { "{urn:example}Pairs/k": {} }, ordered)).rejects.toThrow(
      '"{urn:example}Pairs/k" is repeated',
    );
  });
});

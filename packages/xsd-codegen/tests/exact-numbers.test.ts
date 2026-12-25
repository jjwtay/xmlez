/** `numbers: "exact"`: bigint and @xmlDecimal where a number would lose digits. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generateFromProgram } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles, loadSchemaSet } from "@xmlez/xsd";
import { createGenerator } from "ts-json-schema-generator";
import { describe, expect, expectTypeOf, it } from "vitest";

import { generateTypesFromXsd, type CodegenOptions, type CodegenStyle } from "@xmlez/xsd-codegen";

import { components } from "./components.js";
import { createTestProject } from "./helpers.js";

const BIG = "123456789012345678901234567890";

const restriction = (base: string, facets: string): string =>
  `<xs:simpleType><xs:restriction base="${base}">${facets}</xs:restriction></xs:simpleType>`;
const facet = (name: string, value: string): string => `<xs:${name} value="${value}"/>`;
const union = (types: string): string =>
  `<xs:simpleType><xs:union memberTypes="${types}"/></xs:simpleType>`;
const list = (type: string): string =>
  `<xs:simpleType><xs:list itemType="${type}"/></xs:simpleType>`;

/** The name of an element, its type, its TypeScript type, its number tag, and a text it keeps. */
type Case = readonly [
  name: string,
  type: string,
  expected: string,
  tag: "@xmlInteger" | "@xmlDecimal" | undefined,
  text: string,
];

const builtIns = (names: string, expected: string, tag: Case[3], text: string): Case[] =>
  names.split(" ").map((name) => [`b${name}`, `xs:${name}`, expected, tag, text]);

const MAX = String(Number.MAX_SAFE_INTEGER);

const CASES: readonly Case[] = [
  ...builtIns(
    "int short byte unsignedInt unsignedShort unsignedByte",
    "number",
    "@xmlInteger",
    "7",
  ),
  ...builtIns("long unsignedLong", "bigint", undefined, "9007199254740993"),
  ...builtIns("integer nonNegativeInteger positiveInteger", "bigint", undefined, BIG),
  ...builtIns("nonPositiveInteger negativeInteger", "bigint", undefined, `-${BIG}`),
  ...builtIns("decimal", "string", "@xmlDecimal", "1234567890.12345678900"),
  ...builtIns("float double", "number", undefined, "1.5"),
  ["count", "Count", "Count", undefined, "9007199254740993"],
  ["percent", "Percent", "Percent", "@xmlInteger", "99"],
  ["money", "Money", "Money", "@xmlDecimal", "99999999999999.90"],
  [
    "smallMoney",
    restriction("Money", facet("maxInclusive", "10")),
    "string",
    "@xmlDecimal",
    "1.50",
  ],
  [
    "oneBound",
    restriction("xs:long", facet("minInclusive", "0")),
    "bigint",
    undefined,
    "9007199254740993",
  ],
  [
    "safe",
    restriction("xs:long", facet("minInclusive", `-${MAX}`) + facet("maxInclusive", MAX)),
    "number",
    "@xmlInteger",
    MAX,
  ],
  [
    "unsafe",
    restriction("xs:long", facet("minInclusive", "0") + facet("maxInclusive", "9007199254740992")),
    "bigint",
    undefined,
    "9007199254740992",
  ],
  [
    "exclusive",
    restriction("xs:integer", facet("minExclusive", "0") + facet("maxExclusive", "10")),
    "number",
    "@xmlInteger",
    "9",
  ],
  [
    "digits15",
    restriction("xs:integer", facet("totalDigits", "15")),
    "number",
    "@xmlInteger",
    "999999999999999",
  ],
  [
    "digits16",
    restriction("xs:integer", facet("totalDigits", "16")),
    "bigint",
    undefined,
    "9999999999999999",
  ],
  ["whole", restriction("xs:decimal", facet("fractionDigits", "0")), "bigint", undefined, BIG],
  [
    "smallWhole",
    restriction("xs:decimal", facet("fractionDigits", "0") + facet("totalDigits", "3")),
    "number",
    "@xmlInteger",
    "999",
  ],
  [
    "cents",
    restriction("xs:decimal", facet("fractionDigits", "2") + facet("totalDigits", "18")),
    "string",
    "@xmlDecimal",
    "1234567890123456.70",
  ],
  [
    "listed",
    restriction("xs:integer", facet("enumeration", "1") + facet("enumeration", "2")),
    "number",
    "@xmlInteger",
    "2",
  ],
  [
    "listedBig",
    restriction("xs:integer", facet("enumeration", "1") + facet("enumeration", BIG)),
    "bigint",
    undefined,
    BIG,
  ],
  [
    "listedDecimal",
    restriction("xs:decimal", facet("enumeration", "1.0") + facet("enumeration", "2.5")),
    "string",
    "@xmlDecimal",
    "1.0",
  ],
  ["countOrAll", union("Count All"), 'bigint | "all"', undefined, "9007199254740993"],
  ["countOrAllText", union("Count All"), 'bigint | "all"', undefined, "all"],
  ["intOrAll", union("xs:int All"), 'number | "all"', "@xmlInteger", "all"],
  [
    "someOfUnion",
    restriction("CountOrAll", facet("enumeration", "all") + facet("enumeration", "5")),
    'number | "all"',
    "@xmlInteger",
    "5",
  ],
  ["intOrLong", union("xs:int xs:long"), "bigint", undefined, "9007199254740993"],
  ["intOrShort", union("xs:int xs:short"), "number", "@xmlInteger", "7"],
  ["intOrDecimal", union("xs:int xs:decimal"), "string", "@xmlDecimal", "1.50"],
  ["intOrDouble", union("xs:int xs:double"), "number", undefined, "1.5"],
  ["longOrDouble", union("xs:long xs:double"), "string", undefined, "9007199254740993"],
  ["decimalOrAll", union("xs:decimal All"), "string", undefined, "1.50"],
  ["longs", list("xs:long"), "readonly bigint[]", undefined, "9007199254740993 2"],
  ["decimals", list("xs:decimal"), "readonly string[]", "@xmlDecimal", "1.50 2.0"],
  [
    "mixedList",
    list("CountOrAll"),
    'readonly (bigint | "all")[]',
    undefined,
    "all 9007199254740993",
  ],
];

const TYPES = `
  <xs:simpleType name="Count"><xs:restriction base="xs:long"/></xs:simpleType>
  <xs:simpleType name="Percent"><xs:restriction base="Count">
    <xs:minInclusive value="0"/><xs:maxInclusive value="100"/></xs:restriction></xs:simpleType>
  <xs:simpleType name="Money"><xs:restriction base="xs:decimal">
    <xs:minInclusive value="0"/><xs:maxInclusive value="99999999999999.99"/></xs:restriction></xs:simpleType>
  <xs:simpleType name="All"><xs:restriction base="xs:string">
    <xs:enumeration value="all"/></xs:restriction></xs:simpleType>
  <xs:simpleType name="CountOrAll"><xs:union memberTypes="Count All"/></xs:simpleType>
  <xs:complexType name="Amount"><xs:simpleContent><xs:extension base="xs:decimal">
    <xs:attribute name="id" type="xs:long" use="required"/>
    <xs:attribute name="rate" type="Money" default="1.50"/>
    <xs:attribute name="big" type="xs:integer" default="${BIG}"/>
    <xs:attribute name="fixed" type="xs:long" fixed="9007199254740993"/>
    <xs:attribute name="sizes" default="1 9007199254740993">${list("xs:long")}</xs:attribute>
  </xs:extension></xs:simpleContent></xs:complexType>
  <xs:complexType name="Precise"><xs:simpleContent><xs:extension base="Amount">
    <xs:attribute name="scale" type="xs:byte"/></xs:extension></xs:simpleContent></xs:complexType>
  <xs:complexType name="Few"><xs:simpleContent><xs:restriction base="Count2">
    <xs:maxInclusive value="5"/></xs:restriction></xs:simpleContent></xs:complexType>
  <xs:complexType name="Count2"><xs:simpleContent><xs:extension base="xs:long"/></xs:simpleContent></xs:complexType>`;

const element = ([name, type]: Case): string =>
  type.startsWith("<")
    ? `<xs:element name="${name}">${type}</xs:element>`
    : `<xs:element name="${name}" type="${type}"/>`;

const XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${TYPES}
  <xs:element name="r"><xs:complexType><xs:sequence>
    ${CASES.map(element).join("\n    ")}
    <xs:element name="amount" type="Amount"/>
    <xs:element name="precise" type="Precise"/>
    <xs:element name="few" type="Few"/>
    <xs:element name="many" type="xs:long" maxOccurs="unbounded"/>
    <xs:element name="prices" type="xs:decimal" maxOccurs="unbounded"/>
    <xs:element name="nilLong" type="xs:long" nillable="true"/>
    <xs:element name="nilDecimal" type="xs:decimal" nillable="true"/>
    <xs:element name="nilAmount" type="Amount" nillable="true"/>
    <xs:choice maxOccurs="unbounded">
      <xs:element name="a" type="xs:long"/><xs:element name="b" type="xs:decimal"/>
    </xs:choice>
  </xs:sequence></xs:complexType></xs:element></xs:schema>`;

const NIL = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"';
const xmlOf = (nil: string): string =>
  `<r>${CASES.map(([name, , , , text]) => `<${name}>${text}</${name}>`).join("")}<amount id="9007199254740993" rate="1.20" big="${BIG}" fixed="9007199254740993" sizes="1 9007199254740993">10.00</amount><precise id="1" scale="3">0.10</precise><few>5</few><many>9007199254740993</many><many>2</many><prices>1.10</prices><prices>2</prices><nilLong${nil}/><nilDecimal${nil}/><nilAmount${nil} id="9007199254740993"/><a>9007199254740993</a><b>1.10</b><a>3</a></r>`;
const XML = xmlOf(` ${NIL}`);

const generate = (options: CodegenOptions = {}) =>
  generateTypesFromXsd("main.xsd", { adapter, load: () => XSD, numbers: "exact", ...options });

const propertyOf = (code: string, name: string) => {
  const match = new RegExp(
    `(?:/\\*\\*((?:(?!\\*/).)*)\\*/\\s*)?(?:declare )?readonly ${name}: ([^;]*);`,
    "s",
  ).exec(code);
  return { type: match?.[2], tag: /@xml(?:Integer|Decimal)/.exec(match?.[1] ?? "")?.[0] };
};

/** A document without the declaration for `xsi`, and with short empty tags. */
const plain = (xml: string): string =>
  xml.replaceAll(/ xmlns:xsi="[^"]*"/g, "").replaceAll(/<(\w+)([^>]*)><\/\1>/g, "<$1$2/>");

const styles: readonly CodegenStyle[] = ["interface", "type", "class"];

describe('numbers: "exact"', () => {
  it.each(CASES)("reads %s as %s", async (name, _type, expected, tag) => {
    const { code } = await generate();
    expect(propertyOf(code, name)).toEqual({ type: expected, tag });
  });

  it("warns about unions that only a string keeps", async () => {
    const { diagnostics } = await generate({ roundTrip: true });
    expect(
      diagnostics.map(({ message }) => message).filter((m) => m.includes("digits")),
    ).toHaveLength(2);
  });

  it.each(
    styles.flatMap((style) =>
      [true, false].flatMap((roundTrip) =>
        [true, false].map((jsonSchema) => ({ style, roundTrip, jsonSchema })),
      ),
    ),
  )("keeps every digit through parser and builder: %o", async (options) => {
    for (const nilAttributes of ["drop", "keep"] as const) {
      const { code } = await generate({ ...options, nilAttributes });
      const project = await createTestProject({ "model.ts": code });
      const parser = project.withProgram(["model.ts"], (program) =>
        generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
      );
      expect(parser.diagnostics).toEqual([]);
      await project.write("model.xml.ts", parser.code);
      expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
      const module = await project.load("model.xml.ts");
      const value = module.fn("parseR")(XML, adapter);
      const again = module.fn("parseR")(module.fn("buildR")(value, adapter), adapter);
      expect(again).toEqual(value);
      expect(plain(String(module.fn("buildR")(value, adapter)))).toBe(
        plain(nilAttributes === "keep" ? XML : XML.replace(' id="9007199254740993"/>', "/>")),
      );
    }
  });

  it.each(styles)("writes back what native numbers do: %s", async (style) => {
    const written = async (options: CodegenOptions) => {
      const { code } = await generate({ style, roundTrip: true, ...options });
      const project = await createTestProject({ "model.ts": code });
      const { documents, diagnostics } = generateXsdFromFiles({
        files: [project.file("model.ts")],
        adapter,
      });
      expect(diagnostics).toEqual([]);
      const xml = documents[0]?.xml ?? "";
      return components(await loadSchemaSet("main.xsd", { adapter, load: () => xml }));
    };
    for (const jsonSchema of [true, false]) {
      const exact = await written({ jsonSchema });
      expect(exact).toEqual(await written({ jsonSchema, numbers: "native" }));
    }
  });

  it("has a JSON Schema that ts-json-schema-generator reads", async () => {
    const project = await createTestProject({ "model.ts": (await generate()).code });
    const schema = createGenerator({
      path: project.file("model.ts"),
      type: "*",
      skipTypeCheck: true,
    }).createSchema("*");
    expect(schema.definitions?.["Percent"]).toEqual({ type: "integer", minimum: 0, maximum: 100 });
    // A string has no bounds.
    expect(schema.definitions?.["Money"]).toEqual({ type: "string" });
    expect(schema.definitions?.["Count"]).toEqual({ type: "integer" });
    expect(schema.definitions?.["Amount"]).toMatchObject({
      properties: {
        id: { type: "integer" },
        rate: { $ref: "#/definitions/Money", default: "1.50" },
        value: { type: "string" },
      },
    });
  });

  it("writes defaults with every digit", async () => {
    const { code } = await generate();
    expect(code).toContain(`@default ${BIG}\n`);
    expect(code).toContain("@const 9007199254740993\n");
    expect(code).toContain("@default [1,9007199254740993]\n");
    expect(code).toContain('@default "1.50"');
  });

  it("is an option, native when it is left out", async () => {
    expectTypeOf<CodegenOptions["numbers"]>().toEqualTypeOf<"native" | "exact" | undefined>();
    const { code } = await generate({ numbers: "native" });
    expect(code).not.toMatch(/bigint|@xmlDecimal/);
    const { code: byDefault } = await generateTypesFromXsd("main.xsd", {
      adapter,
      load: () => XSD,
    });
    expect(byDefault).toBe(code);
  });
});

/** Restrictions of simple content, which extend their base and declare its attributes again. */
const REDECLARED = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:simpleType name="Ten"><xs:restriction base="xs:integer">
    <xs:minInclusive value="0"/><xs:maxInclusive value="10"/></xs:restriction></xs:simpleType>
  <xs:complexType name="Count"><xs:simpleContent><xs:extension base="xs:string">
    <xs:attribute name="n" type="xs:integer" use="required"/>
    <xs:attribute name="d" type="xs:decimal"/>
    <xs:attribute name="l">${list("xs:long")}</xs:attribute>
    <xs:attribute name="u">${union("xs:long xs:double")}</xs:attribute>
  </xs:extension></xs:simpleContent></xs:complexType>
  <xs:complexType name="Small"><xs:simpleContent><xs:restriction base="Count">
    <xs:attribute name="n" use="required">${restriction("xs:integer", facet("minInclusive", "0") + facet("maxInclusive", "100"))}</xs:attribute>
    <xs:attribute name="d" type="xs:integer" fixed="5"/>
    <xs:attribute name="l">${list("xs:int")}</xs:attribute>
    <xs:attribute name="u" type="xs:int"/>
  </xs:restriction></xs:simpleContent></xs:complexType>
  <xs:complexType name="Smaller"><xs:simpleContent><xs:restriction base="Small">
    <xs:attribute name="n" type="Ten" use="required"/>
    <xs:attribute name="d" type="xs:byte" default="5"/>
  </xs:restriction></xs:simpleContent></xs:complexType>
  <xs:element name="r"><xs:complexType><xs:sequence>
    <xs:element name="a" type="Count"/><xs:element name="b" type="Small"/><xs:element name="c" type="Smaller"/>
  </xs:sequence><xs:attribute name="f" type="xs:decimal" fixed="1.50"/></xs:complexType></xs:element></xs:schema>`;

describe("an attribute that a restriction declares again", () => {
  const load = { adapter, load: () => REDECLARED, numbers: "exact" } as const;

  it.each(styles.flatMap((style) => [true, false].map((roundTrip) => ({ style, roundTrip }))))(
    "keeps the type that it has in the base: %o",
    async (options) => {
      const { code } = await generateTypesFromXsd("main.xsd", { ...load, ...options });
      expect(code.match(/ n: [^;]*/g)).toEqual([" n: bigint", " n: bigint", " n: bigint"]);
      expect(code.match(/ d\?: [^;]*/g)).toEqual([" d?: string", " d?: string", " d?: string"]);
      expect(code.match(/ u\?: [^;]*/g)).toEqual([" u?: string", " u?: string"]);
      expect(code).toContain('@const "5"');
      expect(code).toContain('@const "1.50"');
      expect(code).toContain('@default "5"');
      expect(code).toContain("@maximum 10");
      const project = await createTestProject({ "model.ts": code });
      const parser = project.withProgram(["model.ts"], (program) =>
        generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
      );
      expect(parser.diagnostics).toEqual([]);
      await project.write("model.xml.ts", parser.code);
      expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
      const module = await project.load("model.xml.ts");
      const xml =
        '<r f="1.50"><a n="9007199254740993" d="1.10" l="1 2" u="1.50">x</a><b n="7" d="5" l="3" u="4">y</b><c l="3" u="4" n="1" d="5">z</c></r>';
      const written = String(module.fn("buildR")(module.fn("parseR")(xml, adapter), adapter));
      expect(written.replace(/ xmlns:xsi="[^"]*"/, "")).toBe(xml);
      if (options.roundTrip) {
        const native = await generateTypesFromXsd("main.xsd", {
          ...load,
          ...options,
          numbers: "native",
        });
        await project.write("native.ts", native.code);
        const [exact, expected] = await Promise.all(
          ["model.ts", "native.ts"].map(async (file) => {
            const { documents } = generateXsdFromFiles({ files: [project.file(file)], adapter });
            const schema = documents[0]?.xml ?? "";
            return components(await loadSchemaSet("main.xsd", { adapter, load: () => schema }));
          }),
        );
        expect(exact).toEqual(expected);
      }
    },
  );
});

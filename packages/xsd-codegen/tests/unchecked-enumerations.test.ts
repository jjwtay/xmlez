/** Enumerations of a union whose listed values can be written in other ways, such as 1 and 01. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { XSD_NAMESPACE, generateXsdFromFiles, loadSchemaSet } from "@xmlez/xsd";
import { beforeAll, describe, expect, it } from "vitest";

import { generateTypesFromXsd } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject, type LoadedModule } from "./helpers.js";

const enumeration = (base: string, ...values: readonly string[]): string =>
  `<xs:restriction base="${base}">${values
    .map((value) => `<xs:enumeration value="${value}"/>`)
    .join("")}</xs:restriction>`;

const simpleType = (name: string, content: string): string =>
  `<xs:simpleType name="${name}">${content}</xs:simpleType>`;

const union = (memberTypes: string, ...inline: readonly string[]): string =>
  `<xs:union${memberTypes === "" ? "" : ` memberTypes="${memberTypes}"`}>${inline
    .map((content) => `<xs:simpleType>${content}</xs:simpleType>`)
    .join("")}</xs:union>`;

const WORD = '<xs:restriction base="xs:string"><xs:pattern value="[a-z]+"/></xs:restriction>';

interface Case {
  readonly union: string;
  readonly values: readonly string[];
  readonly type: string;
  /** The value that the warning names, when the values are not checked. */
  readonly unchecked?: string;
  /** Valid texts, by libxml2: each has to be read, and written back unchanged. */
  readonly valid: readonly string[];
  readonly rejected?: readonly string[];
}

const CASES: Readonly<Record<string, Case>> = {
  IntegerString: {
    union: union("xs:integer xs:string"),
    values: ["x", "1"],
    type: "string",
    unchecked: "1",
    valid: ["1", "01", "+1", "x"],
  },
  StringInteger: {
    union: union("xs:string xs:integer"),
    values: ["1", "x"],
    type: '"1" | "x"',
    valid: ["1", "x"],
    rejected: ["01"],
  },
  TokenInteger: {
    union: union("xs:token xs:integer"),
    values: ["1", "x"],
    type: '"1" | "x"',
    valid: ["1", "x"],
    rejected: ["01"],
  },
  BooleanString: {
    union: union("xs:boolean xs:string"),
    values: ["true", "x"],
    type: "string",
    unchecked: "true",
    valid: ["true", "1", "x"],
  },
  BooleanEnumeration: {
    union: union("xs:boolean", enumeration("xs:string", "auto")),
    values: ["true", "auto"],
    type: "string",
    unchecked: "true",
    valid: ["true", "1", "auto"],
  },
  EnumerationInteger: {
    union: union("", enumeration("xs:string", "1", "x"), "<xs:list itemType='xs:date'/>").replace(
      "</xs:union>",
      '<xs:simpleType><xs:restriction base="xs:integer"/></xs:simpleType></xs:union>',
    ),
    values: ["1", "x"],
    type: '"1" | "x"',
    valid: ["1", "x"],
    rejected: ["01"],
  },
  DecimalString: {
    union: union("xs:decimal xs:string"),
    values: ["1.0", "x"],
    type: "string",
    unchecked: "1.0",
    valid: ["1.0", "1", "x"],
  },
  // Not a decimal, but a double.
  DecimalInfinity: {
    union: union("xs:decimal xs:string"),
    values: ["INF", "1e3"],
    type: '"INF" | "1e3"',
    valid: ["INF", "1e3"],
    rejected: ["1000"],
  },
  DoubleString: {
    union: union("xs:double xs:string"),
    values: ["1e3", "x"],
    type: "string",
    unchecked: "1e3",
    valid: ["1e3", "1000", "x"],
  },
  DateInteger: {
    union: union("xs:date xs:integer"),
    values: ["1"],
    type: "string",
    unchecked: "1",
    valid: ["1", "01"],
  },
  PatternInteger: {
    union: union("", WORD, '<xs:restriction base="xs:integer"/>'),
    values: ["1", "x"],
    type: "string",
    unchecked: "1",
    valid: ["1", "01", "x"],
  },
  PositiveString: {
    union: union("xs:positiveInteger xs:string"),
    values: ["-1", "x"],
    type: '"-1" | "x"',
    valid: ["-1", "x"],
    rejected: ["-01"],
  },
  NoNumber: {
    union: union("xs:integer xs:string"),
    values: ["x", "y"],
    type: '"x" | "y"',
    valid: ["x", "y"],
    rejected: ["z"],
  },
  // The members of a union in a union take its place.
  Nested: {
    union: union("IntegerStringUnion xs:date"),
    values: ["1", "x"],
    type: "string",
    unchecked: "1",
    valid: ["1", "01", "x"],
  },
  NestedLater: {
    union: union("StringIntegerUnion xs:integer"),
    values: ["1", "x"],
    type: '"1" | "x"',
    valid: ["1", "x"],
    rejected: ["01"],
  },
  // A union of numbers and strings has an order too.
  NestedNumbers: {
    union: union("Size xs:string"),
    values: ["1", "x"],
    type: "string",
    unchecked: "1",
    valid: ["1", "01", "x"],
  },
  // A string with a pattern does not end the search, in a union either.
  NestedPattern: {
    union: union("Letters xs:integer"),
    values: ["1", "x"],
    type: "string",
    unchecked: "1",
    valid: ["1", "01", "x"],
  },
  // An enumeration in between takes only what it lists.
  NestedEnumeration: {
    union: union("BooleanString xs:integer"),
    values: ["5", "x"],
    type: "string",
    unchecked: "5",
    valid: ["5", "05", "x"],
  },
};

/** Restrictions of the types above, in steps. */
const STEPS = `
  ${simpleType("Letters", '<xs:restriction base="StringIntegerUnion"><xs:pattern value="[a-z]+"/></xs:restriction>')}
  ${simpleType("StepOne", enumeration("IntegerString", "1"))}
  ${simpleType("StepString", enumeration("IntegerString", "x"))}
  ${simpleType("Pattern", '<xs:restriction base="IntegerStringUnion"><xs:pattern value="[0-9x]+"/></xs:restriction>')}
  ${simpleType("AfterPattern", enumeration("Pattern", "1", "x"))}
  ${simpleType("AfterPatternString", enumeration("Pattern", "x"))}
  ${simpleType("PatternLater", '<xs:restriction base="IntegerString"><xs:pattern value="[0-9x]+"/></xs:restriction>')}`;

const attribute = (name: string): string => `<xs:attribute name="a${name}" type="${name}"/>`;

const NAMES = [
  ...Object.keys(CASES),
  "StepOne",
  "StepString",
  "AfterPattern",
  "AfterPatternString",
  "PatternLater",
];

const schemaOf = (content: string): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${content}</xs:schema>`;

const XSD = schemaOf(`
  ${simpleType("Size", union("xs:integer", enumeration("xs:string", "1", "x")))}
  ${Object.entries(CASES)
    .map(
      ([name, { union: content, values }]) =>
        simpleType(`${name}Union`, content) +
        simpleType(name, enumeration(`${name}Union`, ...values)),
    )
    .join("")}
  ${STEPS}
  <xs:element name="r"><xs:complexType>${NAMES.map(attribute).join("")}</xs:complexType></xs:element>`);

const warningOf = (label: string, value: string): string =>
  `${label}: its values are not checked, since "${value}" can be written in other ways`;

const messagesOf = async (content: string): Promise<string[]> => {
  const { diagnostics } = await generateTypesFromXsd("main.xsd", {
    adapter,
    load: () => schemaOf(content),
  });
  return diagnostics.map(({ message }) => message);
};

describe("an enumeration of a union", () => {
  let code: string;
  let warnings: readonly string[];
  let parser: LoadedModule;

  beforeAll(async () => {
    const result = await generateTypesFromXsd("main.xsd", { adapter, load: () => XSD });
    ({ code } = result);
    warnings = result.diagnostics.map(({ message }) => message);
    const project = await createTestProject({ "model.ts": code });
    const { code: xml, diagnostics } = generate({
      files: [project.file("model.ts")],
      outFile: project.file("model.xml.ts"),
      compilerOptions: STRICT_OPTIONS,
    });
    expect(diagnostics).toEqual([]);
    await project.write("model.xml.ts", xml);
    expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
    parser = await project.load("model.xml.ts");
  });

  const read = (name: string, text: string): unknown =>
    parser.fn("parseR")(`<r a${name}="${text}"/>`, adapter);

  describe.each(Object.entries(CASES))("%s", (name, { type, unchecked, valid }) => {
    it("has the type", () => {
      expect(code).toContain(`export type ${name} = ${type};`);
    });

    it("gives a warning only when its values are not checked", () => {
      const label = `simpleType "${name}"`;
      expect(warnings.filter((message) => message.startsWith(`${label}:`))).toEqual(
        unchecked === undefined ? [] : [warningOf(label, unchecked)],
      );
    });

    it("reads every valid value, and writes it back unchanged", () => {
      for (const text of valid) {
        const value = read(name, text);
        expect(value).toEqual({ kind: "r", [`a${name}`]: text });
        expect(parser.fn("buildR")(value, adapter)).toBe(`<r a${name}="${text}"/>`);
      }
    });
  });

  it.each(
    Object.entries(CASES).flatMap(([name, { rejected }]) =>
      (rejected ?? []).map((text) => [name, text] as const),
    ),
  )("still rejects others when the type is exact: %s, %s", (name, text) => {
    expect(() => read(name, text)).toThrow(`got "${text}"`);
  });

  it.each([
    ["StepOne", "string"],
    ["StepString", '"x"'],
    ["AfterPattern", "string"],
    ["AfterPatternString", '"x"'],
    ["PatternLater", "string"],
  ])("keeps the members when it restricts in steps: %s", (name, type) => {
    expect(code).toContain(`export type ${name} = ${type};`);
  });

  it("gives the warning where the values are listed", () => {
    const labels = ["StepOne", "StepString", "AfterPattern", "AfterPatternString", "PatternLater"];
    expect(
      warnings.filter((message) => labels.some((name) => message.includes(`"${name}"`))),
    ).toEqual(
      expect.arrayContaining([
        warningOf('simpleType "StepOne"', "1"),
        warningOf('simpleType "AfterPattern"', "1"),
      ]),
    );
    expect(warnings).toHaveLength(
      Object.values(CASES).filter(({ unchecked }) => unchecked !== undefined).length + 2,
    );
  });
});

describe("the warning", () => {
  const U = simpleType("U", union("xs:integer xs:string"));
  const inline = `<xs:simpleType>${enumeration("U", "1", "x")}</xs:simpleType>`;

  it("names an attribute with a type of its own", async () => {
    const content = `<xs:attribute name="a">${inline}</xs:attribute>`;
    expect(
      await messagesOf(
        `${U}<xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element>`,
      ),
    ).toEqual([warningOf('element "r" > attribute "a"', "1")]);
  });

  it("names an element with a type of its own", async () => {
    const content = `<xs:sequence><xs:element name="e">${inline}</xs:element></xs:sequence>`;
    expect(
      await messagesOf(
        `${U}<xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element>`,
      ),
    ).toEqual([warningOf('element "r" > element "e"', "1")]);
  });

  it("names the element with the type where it is referred to", async () => {
    const content = `<xs:sequence><xs:element ref="e"/></xs:sequence>`;
    expect(
      await messagesOf(
        `${U}<xs:element name="e">${inline}</xs:element><xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element>`,
      ),
    ).toEqual([warningOf('element "r" > element "e"', "1")]);
  });

  it("is given once with roundTrip, which reads inline types again", async () => {
    const content = `<xs:attribute name="a">${inline}</xs:attribute>`;
    const { diagnostics } = await generateTypesFromXsd("main.xsd", {
      adapter,
      load: () =>
        schemaOf(
          `${U}<xs:element name="r"><xs:complexType>${content}</xs:complexType></xs:element>`,
        ),
      roundTrip: true,
    });
    expect(diagnostics.map(({ message }) => message)).toEqual([
      warningOf('element "r" > attribute "a"', "1"),
    ]);
  });

  it("is not given for facets of a complex type, which are ignored as before", async () => {
    const base = `<xs:complexType name="B"><xs:simpleContent><xs:extension base="U"/></xs:simpleContent></xs:complexType>`;
    const derived = `<xs:complexType name="D"><xs:simpleContent>${enumeration("B", "1", "x")}</xs:simpleContent></xs:complexType>`;
    expect(await messagesOf(`${U}${base}${derived}<xs:element name="r" type="D"/>`)).toEqual([]);
  });

  it("is given once for a type that is used in several places", async () => {
    const S = simpleType("S", enumeration("U", "1", "x"));
    const base = `<xs:complexType name="B"><xs:attribute name="a" type="S"/></xs:complexType>`;
    const derived = `<xs:complexType name="D"><xs:complexContent><xs:extension base="B"><xs:attribute name="b" type="S"/></xs:extension></xs:complexContent></xs:complexType>`;
    expect(await messagesOf(`${derived}${base}${U}${S}<xs:element name="r" type="S"/>`)).toEqual([
      warningOf('simpleType "S"', "1"),
    ]);
  });
});

describe("the schema that is written back", () => {
  it("has the values only when the type has them", async () => {
    const { code } = await generateTypesFromXsd("main.xsd", {
      adapter,
      load: () => XSD,
      roundTrip: true,
    });
    const project = await createTestProject({ "model.ts": code });
    const { documents, diagnostics } = generateXsdFromFiles({
      files: [project.file("model.ts")],
      adapter,
      compilerOptions: STRICT_OPTIONS,
    });
    expect(diagnostics).toEqual([]);
    const set = await loadSchemaSet("main.xsd", { adapter, load: () => documents[0]?.xml ?? "" });
    for (const [name, { values, unchecked }] of Object.entries(CASES)) {
      const node = set.types.get(name)?.node;
      const derivation = node?.kind === "simpleType" ? node.derivation : undefined;
      expect(derivation).toMatchObject({ kind: "restriction", base: `${name}Union` });
      const facets = derivation?.kind === "restriction" ? (derivation.facets ?? []) : [];
      // A list would make valid values invalid, such as 01.
      expect(facets.map((facet) => ("value" in facet ? facet.value : undefined))).toEqual(
        unchecked === undefined ? values : [],
      );
    }
  });
});

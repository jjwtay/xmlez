/** The tag `@xmlDefault`: what to fill in for a required value that is missing or cannot be read. */

import type { XmlReadOptions, XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, expectTypeOf, it } from "vitest";

import {
  type AttributeField,
  type ChoiceField,
  type ElementField,
  extractModel,
  generateFromProgram,
} from "@xmlez/xml-docs";

import { type LoadedModule, createTestProject } from "./helpers.js";

const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const NIL = `${XSI} xsi:nil="true"`;

interface Compiled {
  readonly code: string;
  readonly model: LoadedModule;
  readonly module: LoadedModule;
  /** The value of a document, the reports, and the document that is written from it. */
  read(root: string, xml: string, options?: XmlReadOptions): Result;
}

interface Result {
  readonly value: unknown;
  readonly reports: readonly string[];
}

async function compile(source: string): Promise<Compiled> {
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return {
    code,
    model: await project.load("model.ts"),
    module,
    read(root, xml, options = { errors: "report" }) {
      const reports: string[] = [];
      const value = module.fn(`parse${root}`)(xml, adapter, {
        ...options,
        onReport: ({ reason, path }: XmlReadReport) => reports.push(`${reason} ${path}`),
      });
      return { value, reports };
    },
  };
}

/** Reads, and expects the same value from what is written of it, without the option `errors`. */
function readTwice(compiled: Compiled, root: string, xml: string): Result {
  const result = compiled.read(root, xml);
  const written = compiled.module.fn(`build${root}`)(result.value, adapter);
  expect(compiled.module.fn(`parse${root}`)(written, adapter)).toEqual(result.value);
  return result;
}

const SERVICE = `
/** @xmlRoot service */
export interface Service {
  provider?: Provider;
}
export interface Provider {
  name: string;
  /** @xmlDefault {} */
  contact: Contact;
}
export interface Contact {
  phone?: number;
  fax?: Fax;
}
export interface Fax {
  digits: number;
}
`;

describe("@xmlDefault on an object", () => {
  let service: Compiled;
  beforeAll(async () => {
    service = await compile(SERVICE);
  }, 60_000);

  const MISSING = "<service><provider><name>The city</name></provider></service>";
  const FILLED = { provider: { name: "The city", contact: {} } };

  it("is used when the object is missing", () => {
    expect(readTwice(service, "Service", MISSING)).toEqual({
      value: FILLED,
      reports: ["defaultUsed /service/provider/contact"],
    });
    expect(service.read("Service", MISSING, { errors: "ignore" })).toEqual({
      value: FILLED,
      reports: [],
    });
    expect(service.module.fn("buildService")(FILLED, adapter)).toContain("<contact/>");
  });

  it('is not used with errors: "throw"', () => {
    const message = "/service/provider/contact: missing required value";
    expect(() => service.read("Service", MISSING, {})).toThrow(message);
    expect(() => service.read("Service", MISSING, { errors: "throw" })).toThrow(message);
  });

  it("replaces an object that cannot be read as a whole", () => {
    const xml = `<service><provider><name>a</name>
      <contact><phone>1</phone><fax>x</fax><fax><digits>2</digits></fax></contact>
    </provider></service>`;
    expect(service.read("Service", xml).value).toEqual({
      provider: { name: "a", contact: { phone: 1, fax: { digits: 2 } } },
    });
  });

  it("does not replace an object that is there", () => {
    const xml =
      "<service><provider><name>a</name><contact><phone>1</phone></contact></provider></service>";
    expect(service.read("Service", xml)).toEqual({
      value: { provider: { name: "a", contact: { phone: 1 } } },
      reports: [],
    });
  });

  it("still leaves out the parent for another value", () => {
    expect(service.read("Service", "<service><provider/></service>")).toEqual({
      value: {},
      reports: ["invalid /service/provider"],
    });
  });

  it("changes nothing in the generated code without the tag", async () => {
    const { code } = await compile(SERVICE.replace("/** @xmlDefault {} */", ""));
    expect(code).not.toContain("orDefault");
  });
});

describe("@xmlDefault at every depth", () => {
  const MODEL = `
export class Deep {
  readonly label: string;
  /** @xmlAttribute */
  readonly sizes?: readonly number[];
  constructor(fields: { label: string; sizes?: readonly number[] }) {
    this.label = fields.label;
    if (fields.sizes !== undefined) this.sizes = fields.sizes;
  }
}
export class Part {
  /** @xmlKind */
  readonly kind = "part";
  readonly deep: readonly Deep[];
  constructor(fields: { kind: "part"; deep: readonly Deep[] }) {
    this.deep = fields.deep;
  }
}
export class Whole {
  readonly part: Part;
  readonly codes: readonly number[];
  constructor(fields: { part: Part; codes: readonly number[] }) {
    this.part = fields.part;
    this.codes = fields.codes;
  }
}
export interface Circle {
  /** @xmlKind circle */
  kind: "round";
  /** @xmlAttribute */
  r: number;
}
export interface Square {
  /** @xmlKind */
  kind: "square";
}
export interface Plain {
  /** @xmlType */
  type?: "Plain";
  a: string;
}
export interface Special {
  /** @xmlType */
  type: "Special";
  b: bigint;
}
export interface Gone {
  /** @xmlNil */
  nil: true;
  /** @xmlAttribute */
  why?: string;
}
export interface Known {
  c: string;
}
export interface Mixed {
  content: (string | Circle | Square)[];
}
export interface Raw {
  /** @xmlAny */
  nodes: XmlNode[];
  /** @xmlAnyAttribute */
  others: Record<string, string>;
}
export interface Priced {
  /** @xmlAttribute */
  currency?: "EUR" | "USD";
  /** @xmlText */
  value: number;
}
export interface Shapes {
  shapes: (Circle | Square)[];
}
export interface Every {
  shape: Circle | Square;
  more: Shapes;
  typed: Plain | Special;
  typeds: (Plain | Special)[];
  nil: Known | Gone;
  nils: (Known | null)[];
  mixed: Mixed;
  raw: Raw;
  price: Priced;
  /** @xmlList */
  list: Known[];
  /** @xmlTokens */
  tokens: boolean[];
  exact: bigint;
  /** @xmlDecimal */
  decimal: string;
  size: number | "all";
  double: number;
  /** @minItems 1 */
  empty: string[];
  "with-dash": string;
}
/** @xmlRoot root */
export interface Root {
  /** @xmlDefault { "part": { "deep": [{ "label": "x" }, { "label": "y", "sizes": [1, 2] }] }, "codes": [] } */
  whole: Whole;
}
/** @xmlRoot all */
export interface All {
  /**
   * @xmlDefault {
   *   "shape": { "kind": "round", "r": 1 },
   *   "more": { "shapes": [{ "kind": "square" }, { "kind": "round", "r": 2 }] },
   *   "typed": { "a": "x" },
   *   "typeds": [{ "type": "Special", "b": 5 }, { "type": "Plain", "a": "y" }],
   *   "nil": { "nil": true, "why": "gone" },
   *   "nils": [{ "c": "z" }, null],
   *   "mixed": { "content": ["a", { "kind": "square" }, "b"] },
   *   "raw": {
   *     "nodes": [{ "more": [{ "#text": "t" }], ":@": { "\\u0040_k": "v" } }],
   *     "others": { "x": "1" }
   *   },
   *   "price": { "currency": "EUR", "value": 1.5 },
   *   "list": [{ "c": "w" }],
   *   "tokens": [true, false],
   *   "exact": 7,
   *   "decimal": "1.50",
   *   "size": "all",
   *   "double": 1e20,
   *   "empty": [],
   *   "with-dash": "d"
   * }
   */
  every: Every;
}
`;
  let deep: Compiled;
  beforeAll(async () => {
    deep = await compile(`import type { XmlNode } from "@xmlez/adapter";\n${MODEL}`);
  }, 60_000);

  const isA = (value: unknown, name: string): boolean =>
    Object.getPrototypeOf(value) === deep.model.fn(name).prototype;

  it("makes an instance of each class, and fills in the kind", () => {
    const { value, reports } = readTwice(deep, "Root", "<root/>");
    expect(reports).toEqual(["defaultUsed /root/whole"]);
    expect(value).toMatchObject({
      whole: {
        part: { kind: "part", deep: [{ label: "x" }, { label: "y", sizes: [1, 2] }] },
        codes: [],
      },
    });
    const { whole } = value as { whole: { part: { deep: readonly unknown[] } } };
    expect(isA(whole, "Whole")).toBe(true);
    expect(isA(whole.part, "Part")).toBe(true);
    expect(whole.part.deep.map((item) => isA(item, "Deep"))).toEqual([true, true]);
  });

  it("does not share an object or array between two results", () => {
    const [a, b] = [1, 2].map(() => deep.read("Root", "<root/>").value) as readonly {
      whole: { codes: unknown; part: { deep: readonly { sizes?: unknown }[] } };
    }[];
    expect(a).toEqual(b);
    expect(a?.whole).not.toBe(b?.whole);
    expect(a?.whole.codes).not.toBe(b?.whole.codes);
    expect(a?.whole.part).not.toBe(b?.whole.part);
    expect(a?.whole.part.deep).not.toBe(b?.whole.part.deep);
    expect(a?.whole.part.deep[1]?.sizes).not.toBe(b?.whole.part.deep[1]?.sizes);
  });

  it("can have a property of every kind", () => {
    const { value, reports } = readTwice(deep, "All", "<all/>");
    expect(reports).toEqual(["defaultUsed /all/every"]);
    expect(value).toEqual({
      every: {
        shape: { kind: "round", r: 1 },
        more: { shapes: [{ kind: "square" }, { kind: "round", r: 2 }] },
        typed: { a: "x" },
        typeds: [
          { type: "Special", b: 5n },
          { type: "Plain", a: "y" },
        ],
        nil: { nil: true, why: "gone" },
        nils: [{ c: "z" }, null],
        mixed: { content: ["a", { kind: "square" }, "b"] },
        raw: { nodes: [{ more: [{ "#text": "t" }], ":@": { "@_k": "v" } }], others: { x: "1" } },
        price: { currency: "EUR", value: 1.5 },
        list: [{ c: "w" }],
        tokens: [true, false],
        exact: 7n,
        decimal: "1.50",
        size: "all",
        double: 1e20,
        empty: [],
        "with-dash": "d",
      },
    });
  });
});

describe("@xmlDefault with other tags and types", () => {
  const MODEL = `
export interface Base {
  /** @xmlDefault "base" */
  title: string;
}
export interface Extended extends Base {
  more?: string;
}
export interface Restricted extends Base {
  /** Without a default. */
  title: "a" | "b";
}
/** @xmlRoot r */
export interface R {
  extended?: Extended;
  restricted?: Restricted;
  simple?: Simple;
}
export interface Simple {
  /**
   * @xmlAttribute
   * @xmlDefault "id"
   */
  id: string;
  /**
   * @default 1
   * @xmlDefault 2
   */
  both: number;
  /** @xmlDefault 9007199254740993 */
  exact: bigint;
  /** @xmlDefault "b" */
  choice: "a" | "b";
  /**
   * @xmlDefault "call \\u0040support, \\u0060\\u0060\\u0060 *\\/"
   * @xmlElement text
   */
  escaped: string;
  /**
   * @xmlTokens
   * @xmlDefault []
   */
  list: number[];
}
`;
  let other: Compiled;
  beforeAll(async () => {
    other = await compile(MODEL);
  }, 60_000);

  it("is used for simple types, and wins over @default", () => {
    expect(readTwice(other, "R", "<r><simple/></r>")).toEqual({
      value: {
        simple: {
          id: "id",
          both: 2,
          exact: 9007199254740993n,
          choice: "b",
          escaped: "call @support, ``` */",
          list: [],
        },
      },
      reports: ["@id", "both", "exact", "choice", "text", "list"].map(
        (name) => `defaultUsed /r/simple/${name}`,
      ),
    });
  });

  it("counts for a type that extends the type with the tag", () => {
    expect(other.read("R", "<r><extended/></r>")).toEqual({
      value: { extended: { title: "base" } },
      reports: ["defaultUsed /r/extended/title"],
    });
  });

  it("does not count for a type that declares the property itself", () => {
    expect(other.read("R", "<r><restricted/></r>")).toEqual({
      value: {},
      reports: ["invalid /r/restricted"],
    });
  });
});

describe("@xmlDefault on a property that can be nil", () => {
  const MODEL = `
export interface T {
  a: string;
}
export interface TNil {
  /** @xmlNil */
  nil: true;
  /** @xmlAttribute */
  nilReason?: string;
}
export interface K {
  /** @xmlKind k */
  kind: "k";
  a?: string;
}
export interface KNil {
  /** @xmlKind k */
  kind: "k";
  /** @xmlNil */
  nil: true;
}
/** @xmlRoot r */
export interface R {
  o?: O;
}
export interface O {
  /** @xmlDefault null */
  asNull: T | null;
  /** @xmlDefault { "a": "x" } */
  asValue: T | null;
  /** @xmlDefault { "nil": true, "nilReason": "unknown" } */
  asNil: T | TNil;
  /** @xmlDefault { "a": "y" } */
  notNil: T | TNil;
  /** @xmlDefault null */
  simple: number | null;
  /** @xmlDefault { "kind": "k", "nil": true } */
  withKind: K | KNil;
}
`;
  let nil: Compiled;
  beforeAll(async () => {
    nil = await compile(MODEL);
  }, 60_000);

  it("can be null, the type, or the type for the nil element", () => {
    expect(readTwice(nil, "R", "<r><o/></r>")).toEqual({
      value: {
        o: {
          asNull: null,
          asValue: { a: "x" },
          asNil: { nil: true, nilReason: "unknown" },
          notNil: { a: "y" },
          simple: null,
          withKind: { kind: "k", nil: true },
        },
      },
      reports: ["asNull", "asValue", "asNil", "notNil", "simple", "k"].map(
        (name) => `defaultUsed /r/o/${name}`,
      ),
    });
  });

  it("does not replace a nil element of the document", () => {
    const xml = `<r><o>
      <asNull ${NIL}/><asValue ${NIL}/><asNil ${NIL}/><notNil ${NIL}/><simple ${NIL}/><k ${NIL}/>
    </o></r>`;
    expect(nil.read("R", xml)).toEqual({
      value: {
        o: {
          asNull: null,
          asValue: null,
          asNil: { nil: true },
          notNil: { nil: true },
          simple: null,
          withKind: { kind: "k", nil: true },
        },
      },
      reports: [],
    });
  });
});

const feature = (content: string): string =>
  `<feature xmlns="urn:f" xmlns:v="urn:v">${content}</feature>`;

describe('@xmlDefault with unknownMembers: "leaveOut"', () => {
  const MODEL = `
export interface Note {
  /** @xmlKind */
  kind: "note";
}
export interface Slot {
  /** @xmlOpenGroup */
  member: Note;
}
export interface Extension {
  slot: Slot;
}
export interface Empty {
  text?: string;
}
/**
 * @xmlRoot feature
 * @xmlNamespace urn:f f
 */
export interface Feature {
  inner?: Inner;
  around?: Around;
  tagged?: Tagged;
}
/** @xmlNamespace urn:f f */
export interface Inner {
  /** @xmlDefault { "slot": { "member": {} } } */
  extension: Extension;
}
/** @xmlNamespace urn:f f */
export interface Around {
  name: string;
  inner: Inner;
}
/** @xmlNamespace urn:f f */
export interface Tagged {
  /**
   * @xmlOpenGroup
   * @xmlDefault { "text": "x" }
   */
  extension: Empty;
}
`;
  let open: Compiled;
  beforeAll(async () => {
    open = await compile(
      MODEL.replaceAll(
        "export interface Extension",
        "/** @xmlNamespace urn:f f */\nexport interface Extension",
      ).replaceAll("export interface Slot", "/** @xmlNamespace urn:f f */\nexport interface Slot"),
    );
  }, 60_000);

  const both: XmlReadOptions = { errors: "report", unknownMembers: "leaveOut" };
  const DEFAULT = { slot: { member: { kind: "note" } } };

  it("is used for an object that an unknown member would leave out", () => {
    const xml = feature("<inner><extension><slot><v:x/></slot></extension></inner>");
    const value = { inner: { extension: DEFAULT } };
    expect(open.read("Feature", xml)).toEqual({
      value,
      reports: ["defaultUsed /feature/inner/extension"],
    });
    expect(open.read("Feature", xml, both)).toEqual({
      value,
      reports: [
        "unknownElement /feature/inner/extension/slot/x",
        "defaultUsed /feature/inner/extension",
      ],
    });
    expect(open.read("Feature", xml, { ...both, errors: "ignore" })).toEqual({
      value,
      reports: [],
    });
  });

  it("keeps the objects around it", () => {
    const xml = feature(
      "<around><name>a</name><inner><extension><slot><v:x/></slot></extension></inner></around>",
    );
    expect(open.read("Feature", xml, both).value).toEqual({
      around: { name: "a", inner: { extension: DEFAULT } },
    });
  });

  it("is used for the property with the tag @xmlOpenGroup", () => {
    const xml = feature("<tagged><v:x/></tagged>");
    const value = { tagged: { extension: { text: "x" } } };
    expect(open.read("Feature", xml)).toEqual({
      value,
      reports: ["unknownElement /feature/tagged/x", "defaultUsed /feature/tagged/extension"],
    });
    expect(open.read("Feature", xml, both)).toEqual({
      value,
      reports: ["unknownElement /feature/tagged/x", "defaultUsed /feature/tagged/extension"],
    });
  });

  it('is not used with "leaveOut" alone', () => {
    const xml = feature("<inner><extension><slot><v:x/></slot></extension></inner>");
    expect(open.read("Feature", xml, { unknownMembers: "leaveOut" })).toEqual({
      value: {},
      reports: ["unknownElement /feature/inner/extension/slot/x"],
    });
  });
});

const TYPES = `
export interface Item {
  name: string;
  count?: number;
  inner?: Inner;
}
export interface Inner {
  /** @xmlInteger */
  serial?: number;
  exact?: bigint;
  tags?: string[];
  shape?: A | B;
  raw?: Raw;
}
export interface Raw {
  /** @xmlAny */
  nodes?: XmlNode[];
  /** @xmlAnyAttribute */
  others?: Record<string, string>;
}
export interface A {
  /** @xmlKind */
  kind: "a";
}
export interface B {
  /** @xmlKind */
  kind: "b";
  /** @xmlAttribute */
  r: number;
}
export interface X {
  /** @xmlType */
  type?: "X";
}
export interface Y {
  /** @xmlType */
  type: "Y";
}
`;

const extract = async (property: string) => {
  const project = await createTestProject({
    "model.ts": `import type { XmlNode } from "@xmlez/adapter";
/** @xmlRoot r */
export interface R {
${property}
}
${TYPES}`,
  });
  return project.withProgram(["model.ts"], (program) => {
    const { model, diagnostics } = extractModel(program);
    return {
      field: model.types.find((type) => type.name === "R")?.fields[0],
      messages: diagnostics.map(({ message }) => message),
      lines: diagnostics.map(({ line }) => line),
    };
  });
};

const REQUIREMENT =
  "@xmlDefault requires a property for an attribute or one element, which is not optional and has a simple type or one object type";

describe("a wrong @xmlDefault", () => {
  it.each([
    ["an optional property", "/** @xmlDefault {} */\n v?: Item;"],
    ["a repeated property", "/** @xmlDefault [] */\n v: Item[];"],
    ["a union told apart by its kinds", '/** @xmlDefault { "kind": "a" } */\n v: A | B;'],
    ["a union told apart by xsi:type", "/** @xmlDefault {} */\n v: X | Y;"],
    ["the text", '/**\n * @xmlText\n * @xmlDefault "x"\n */\n v: string;'],
    ["a list", "/**\n * @xmlList\n * @xmlDefault []\n */\n v: string[];"],
    ["the kind", '/**\n * @xmlKind\n * @xmlDefault "a"\n */\n v: "a";'],
    ["the nodes of @xmlAny", "/**\n * @xmlAny\n * @xmlDefault []\n */\n v: XmlNode[];"],
  ])("is an error on %s", async (_label, property) => {
    expect((await extract(property)).messages).toEqual([REQUIREMENT]);
  });

  it.each([
    ["nothing", "string", "", ""],
    ["no JSON", "string", "a b", "a b"],
    ["text that ends at an @", "string", '"call @support"', '"call'],
  ])("is an error with %s", async (_label, type, text, shown) => {
    expect((await extract(`/** @xmlDefault ${text} */\n v: ${type};`)).messages).toEqual([
      `@xmlDefault requires JSON, with an @ in it as \\u0040 and a backtick as \\u0060; got '${shown}'`,
    ]);
  });

  it.each([
    ["string", "1", "the value must be a string, got 1"],
    ["string", "null", "the value must be a string, got null"],
    ["number", '"1"', 'the value must be a number, got "1"'],
    ["number", "1e400", "the value must be a number, got one that is too large"],
    ["boolean", "{}", "the value must be a boolean, got an object"],
    ["bigint", "1.5", "the value must be a safe integer, got 1.5"],
    ['"a" | "b"', '"c"', 'the value must be one of "a", "b", got "c"'],
    ['number | "all"', "true", 'the value must be one of "all" or a number, got true'],
    ["Item", "[]", "the value must be an object, got an array"],
    ["Item", "null", "the value must be an object, got null"],
    ["Item", "{}", 'the value must have the property "name"'],
    ["Item", '{ "name": "a", "x": 1 }', 'the value has the property "x", which Item does not have'],
    ["Item", '{ "name": "a", "count": "1" }', '/count must be a number, got "1"'],
    [
      "Item",
      '{ "name": "a", "inner": { "serial": 9007199254740993 } }',
      "/inner/serial must be a safe integer, got 9007199254740992",
    ],
    [
      "Item",
      '{ "name": "a", "inner": { "exact": 9007199254740993 } }',
      "/inner/exact must be a safe integer, got 9007199254740992",
    ],
    [
      "Item",
      '{ "name": "a", "inner": { "tags": ["b", 2] } }',
      "/inner/tags/1 must be a string, got 2",
    ],
    ["Item", '{ "name": "a", "inner": { "tags": "b" } }', '/inner/tags must be an array, got "b"'],
    [
      "Item",
      '{ "name": "a", "inner": { "shape": { "kind": "b" } } }',
      '/inner/shape must have the property "r"',
    ],
    [
      "Item",
      '{ "name": "a", "inner": { "shape": { "kind": "c" } } }',
      '/inner/shape/kind must be one of "a", "b", got "c"',
    ],
    [
      "Item",
      '{ "name": "a", "inner": { "raw": { "nodes": [{ "x": "y" }] } } }',
      '/inner/raw/nodes/0/x must be an array, got "y"',
    ],
    [
      "Item",
      '{ "name": "a", "inner": { "raw": { "nodes": [{ "x": [], "y": [] }] } } }',
      "/inner/raw/nodes/0 must be an XmlNode, got an object",
    ],
    [
      "Item",
      '{ "name": "a", "inner": { "raw": { "nodes": [{ "x": [], ":@": { "y": "z" } }] } } }',
      '/inner/raw/nodes/0/:@ has the attribute "y", which must start with @_',
    ],
    [
      "Item",
      '{ "name": "a", "inner": { "raw": { "others": { "x": 1 } } } }',
      "/inner/raw/others/x must be a string, got 1",
    ],
  ])("is an error for the type %s with %s", async (type, text, problem) => {
    const { messages, lines } = await extract(`/** @xmlDefault ${text} */\n v: ${type};`);
    expect(messages).toEqual([`@xmlDefault does not fit: ${problem}`]);
    expect(lines).toEqual([4]);
  });

  it("is reported once for the types that inherit it", async () => {
    const project = await createTestProject({
      "model.ts": `/** @xmlRoot r */
export interface R {
  b: B;
  c: C;
}
export interface A {
  /** @xmlDefault 1 */
  v: string;
}
export interface B extends A {}
export interface C extends A {}
`,
    });
    const messages = project.withProgram(["model.ts"], (program) =>
      extractModel(program).diagnostics.map(({ message }) => message),
    );
    expect(messages).toEqual(["@xmlDefault does not fit: the value must be a string, got 1"]);
  });
});

describe("@xmlDefault in the model", () => {
  it("is the JSON of the tag, and not among the annotations", async () => {
    const { field, messages } = await extract(
      '/**\n * @xmlDefault { "name": "a" }\n * @default {}\n */\n v: Item;',
    );
    expect(messages).toEqual([]);
    expect(field).toMatchObject({
      kind: "element",
      xmlDefault: '{ "name": "a" }',
      annotations: [{ name: "default", text: "{}" }],
    });
    expect((await extract("v: Item;")).field).not.toHaveProperty("xmlDefault");
  });

  it("has a type", () => {
    expectTypeOf<AttributeField["xmlDefault"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<ElementField["xmlDefault"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<ChoiceField["xmlDefault"]>().toEqualTypeOf<string | undefined>();
  });
});

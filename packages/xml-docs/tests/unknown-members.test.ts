/** The read option `unknownMembers`, for properties with `@xmlOpenGroup`. */

import { XmlDataError, type XmlReadOptions, type XmlReadReport } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, expectTypeOf, it } from "vitest";

import { extractModel, generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

/** `TAG` stands for the tag, so that the same types can be compiled without it. */
const MODEL = `
/**
 * @xmlRoot feature
 * @xmlNamespace urn:f f
 */
export interface Feature {
  name?: string;
  extension?: Extension[];
  one?: Extension;
  wrapper?: Wrapper;
  must?: Must;
  single?: Single;
  code?: Code;
  /** @xmlList */
  listed?: Extension[];
  choices?: (Slot | Note)[];
  chosen?: Chosen;
  typedOne?: TypedOne;
  nilOne?: NilOne;
  nullOne?: NullOne;
  typed?: Small | Large;
  open?: Open;
  two?: Two;
  mixed?: Mixed;
  maybeNil?: Event | null;
  mustNil?: MustNil;
  withDefault?: WithDefault;
}
/** @xmlNamespace urn:f f */
export interface Extension {
  /** @xmlAttribute */
  size?: number;
  label?: string;
  /** TAG */
  abstractExtension: Event | Other;
  needed?: number;
}
/** @xmlNamespace urn:f f */
export interface Event {
  /** @xmlKind eventExtension */
  kind: "event";
  at: number;
}
/** @xmlNamespace urn:f f */
export interface Other {
  /** @xmlKind otherExtension */
  kind: "other";
}
/** @xmlNamespace urn:f f */
export interface Wrapper {
  before?: number;
  extension: Extension;
  after?: number;
}
/** @xmlNamespace urn:f f */
export interface Must {
  /** @xmlAttribute */
  id: string;
  /** TAG */
  member: Event;
  last: number;
}
/** @xmlNamespace urn:f f */
export interface Single {
  /** TAG */
  eventExtension: Event;
}
/** @xmlNamespace urn:f f */
export interface Code {
  /** TAG */
  code: number;
}
/** @xmlNamespace urn:f f */
export interface Slot extends Extension {
  /** @xmlKind */
  kind: "slot";
}
/** @xmlNamespace urn:f f */
export interface Note {
  /** @xmlKind */
  kind: "note";
}
/** @xmlNamespace urn:f f */
export interface Chosen {
  slot: Slot | Note;
}
/** @xmlNamespace urn:f f */
export interface TypedOne {
  typed: Small | Large;
}
/** @xmlNamespace urn:f f */
export interface NilOne {
  extension: Extension | ExtensionNil;
}
/** @xmlNamespace urn:f f */
export interface ExtensionNil {
  /** @xmlNil */
  nil: true;
  /** @xmlAttribute */
  why?: string;
}
/** @xmlNamespace urn:f f */
export interface NullOne {
  /** TAG */
  eventExtension: Event | null;
}
/** @xmlNamespace urn:f f */
export interface Small extends Extension {
  /** @xmlType */
  type: "Small";
}
/** @xmlNamespace urn:f f */
export interface Large {
  /** @xmlType */
  type: "Large";
}
/** @xmlNamespace urn:f f */
export interface Open {
  /** TAG */
  eventExtension: Event;
  /** @xmlAny */
  rest?: XmlNode[];
}
/** @xmlNamespace urn:f f */
export interface Two {
  /** TAG */
  eventExtension: Event;
  /** TAG */
  code: number;
}
/** @xmlNamespace urn:f f */
export interface Mixed {
  content: (string | Slot)[];
}
/**
 * @xmlRoot strict
 * @xmlNamespace urn:f f
 */
export interface Strict {
  extension: Extension;
}
/** @xmlNamespace urn:f f */
export interface MustNil {
  eventExtension: Event | null;
}
/** @xmlNamespace urn:f f */
export interface WithDefault {
  /**
   * TAG
   * @default 7
   */
  code: number;
}
/**
 * @xmlRoot defaulted
 * @xmlNamespace urn:f f
 */
export interface Defaulted {
  withDefault: WithDefault;
}
`;

type Parse = (name: string, xml: string, options?: XmlReadOptions) => unknown;

async function compile(tag: string): Promise<{ readonly code: string; readonly parse: Parse }> {
  const source = `import type { XmlNode } from "@xmlez/adapter";\n${MODEL.replaceAll("TAG", tag)}`;
  const project = await createTestProject({ "model.ts": source });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  expect(project.typeErrors(["model.ts", "model.xml.ts"])).toEqual([]);
  const module = await project.load("model.xml.ts");
  return { code, parse: (name, xml, options) => module.fn(name)(xml, adapter, options) };
}

let tagged: Parse;
let taggedCode: string;
let untagged: Parse;
let untaggedCode: string;

beforeAll(async () => {
  ({ parse: tagged, code: taggedCode } = await compile("@xmlOpenGroup"));
  ({ parse: untagged, code: untaggedCode } = await compile("A member."));
}, 60_000);

const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const V = 'xmlns:v="urn:vendor"';
const EVENT = "<eventExtension><at>1</at></eventExtension>";
const event = { abstractExtension: { kind: "event", at: 1 } };
const feature = (content: string): string => `<feature xmlns="urn:f" ${V}>${content}</feature>`;
const ext = (content: string, attributes = ""): string =>
  `<extension ${attributes}>${content}</extension>`;

/** What a document is read as, or the message of its error, and the reports. */
function reading(
  parse: Parse,
  xml: string,
  options: XmlReadOptions = { unknownMembers: "leaveOut" },
  name = "parseFeature",
) {
  const reports: string[] = [];
  const onReport = ({ reason, path }: XmlReadReport) => reports.push(`${reason} ${path}`);
  try {
    return { value: parse(name, xml, { ...options, onReport }), reports };
  } catch (error) {
    expect(error).toBeInstanceOf(XmlDataError);
    return { error: error instanceof XmlDataError ? error.message : undefined, reports };
  }
}

type Outcome = object | string;

/** The content of a feature, the feature or the error, and the reports. */
type Case = readonly [
  label: string,
  content: string,
  outcome: Outcome,
  reports: readonly string[],
  options?: XmlReadOptions,
];

const LEFT_OUT: readonly Case[] = [
  [
    "a foreign member in a list",
    `<name>n</name>${ext("<v:vendor/>")}`,
    { name: "n" },
    ["unknownElement /feature/extension[0]/vendor"],
  ],
  [
    "a foreign member beside another extension with a known one",
    ext("<v:vendor><v:x/></v:vendor>") + ext(EVENT),
    { extension: [event] },
    ["unknownElement /feature/extension[0]/vendor"],
  ],
  [
    "two foreign members in one parent",
    ext('<v:a/><w:b xmlns:w="urn:w"/>'),
    {},
    ["unknownElement /feature/extension[0]/a", "unknownElement /feature/extension[0]/b"],
  ],
  [
    "a foreign member beside known elements of the parent",
    ext("<label>x</label><v:vendor/><needed>2</needed>", 'size="1"'),
    {},
    ["unknownElement /feature/extension[0]/vendor"],
  ],
  ["an optional parent", "<one><v:vendor/></one>", {}, ["unknownElement /feature/one/vendor"]],
  [
    "a required parent in an optional one",
    `<name>n</name><wrapper><before>1</before>${ext("<v:vendor/>")}<after>2</after></wrapper>`,
    { name: "n" },
    ["unknownElement /feature/wrapper/extension/vendor"],
  ],
  [
    "a head with a single member",
    "<single><v:vendor/></single>",
    {},
    ["unknownElement /feature/single/vendor"],
  ],
  [
    "a head with a single member of a simple type",
    "<code><v:vendor/></code>",
    {},
    ["unknownElement /feature/code/vendor"],
  ],
  ["two heads in one parent", "<two><v:vendor/></two>", {}, ["unknownElement /feature/two/vendor"]],
  [
    "an item of an @xmlList",
    `<listed><item><v:vendor/></item><item>${EVENT}</item></listed>`,
    { listed: [event] },
    ["unknownElement /feature/listed/item[0]/vendor"],
  ],
  [
    "a member of a repeated union",
    "<note/><slot><v:vendor/></slot>",
    { choices: [{ kind: "note" }] },
    ["unknownElement /feature/slot[0]/vendor"],
  ],
  [
    "a type that xsi:type names",
    `<typed ${XSI} xmlns:f="urn:f" xsi:type="f:Small"><v:vendor/></typed>`,
    {},
    ["unknownElement /feature/typed/vendor"],
  ],
  [
    "a required union in an optional parent",
    "<chosen><slot><v:vendor/></slot></chosen>",
    {},
    ["unknownElement /feature/chosen/slot/vendor"],
  ],
  [
    "a required element with xsi:type in an optional parent",
    `<typedOne><typed ${XSI} xmlns:f="urn:f" xsi:type="f:Small"><v:vendor/></typed></typedOne>`,
    {},
    ["unknownElement /feature/typedOne/typed/vendor"],
  ],
  [
    "a required element with a type for xsi:nil in an optional parent",
    `<nilOne>${ext("<v:vendor/>")}</nilOne>`,
    {},
    ["unknownElement /feature/nilOne/extension/vendor"],
  ],
  [
    "a member that can be null",
    "<nullOne><v:vendor/></nullOne>",
    {},
    ["unknownElement /feature/nullOne/vendor"],
  ],
  [
    "an item of mixed content",
    `<mixed>a<slot><v:vendor/></slot>b</mixed>`,
    { mixed: { content: ["a", "b"] } },
    ["unknownElement /feature/mixed/slot[0]/vendor"],
  ],
  [
    "an alias for a namespace that is foreign too",
    ext("<v:vendor/>"),
    {},
    ["unknownElement /feature/extension[0]/vendor"],
    { namespaceAliases: { "urn:vendor": "urn:other" } },
  ],
];

/** The cases by name, for the titles of the tests. */
const named = (cases: readonly Case[]) =>
  cases.map(([label, content, outcome, reports, options]) => ({
    label,
    content,
    outcome,
    reports,
    options,
  }));

const MISSING = "/feature/extension[0]: missing required value";

/** Errors that make the parent one that cannot be read. */
const ERRORS_IN_PARENT: readonly Case[] = [
  ["an empty parent", ext(""), MISSING, []],
  ["a parent with text only", ext("text"), MISSING, ["unknownText /feature/extension[0]"]],
  [
    "a misspelled member",
    ext("<evntExtension/>"),
    MISSING,
    ["unknownElement /feature/extension[0]/evntExtension"],
  ],
  [
    "a misspelled member before a foreign one",
    ext("<evntExtension/><v:vendor/>"),
    MISSING,
    [
      "unknownElement /feature/extension[0]/evntExtension",
      "unknownElement /feature/extension[0]/vendor",
    ],
  ],
  [
    "a misspelled member after a foreign one",
    ext("<v:vendor/><evntExtension/>"),
    MISSING,
    [
      "unknownElement /feature/extension[0]/vendor",
      "unknownElement /feature/extension[0]/evntExtension",
    ],
  ],
  [
    "an unknown member in no namespace",
    ext('<vendor xmlns=""/>'),
    MISSING,
    ["unknownElement /feature/extension[0]/vendor"],
  ],
  [
    "a member with a prefix that is not declared",
    ext("<w:vendor/>"),
    MISSING,
    ["unknownElement /feature/extension[0]/w:vendor"],
  ],
  [
    "a member in a namespace that an alias makes a known one",
    ext("<v:vendor/>"),
    MISSING,
    ["unknownElement /feature/extension[0]/vendor"],
    { namespaceAliases: { "urn:vendor": "urn:f" } },
  ],
  [
    "a known member that is not valid",
    ext("<eventExtension/>"),
    "/feature/extension[0]/eventExtension/at: missing required value",
    [],
  ],
  [
    "a known member that is not valid, beside a foreign one",
    ext("<v:vendor/><eventExtension/>"),
    "/feature/extension[0]/eventExtension/at: missing required value",
    ["unknownElement /feature/extension[0]/vendor"],
  ],
  [
    "an empty known member that emptyScalars reads as absent, beside a foreign one",
    "<code><v:vendor/><code/></code>",
    "/feature/code/code: missing required value",
    ["unknownElement /feature/code/vendor", "emptyValue /feature/code/code"],
    { emptyScalars: "absent" },
  ],
  [
    "another required property that is missing, before the member",
    "<must><v:vendor/><last>1</last></must>",
    "/feature/must/@id: missing required value",
    ["unknownElement /feature/must/vendor"],
  ],
  [
    "another required property that is missing, after the member",
    '<must id="1"><v:vendor/></must>',
    "/feature/must/last: missing required value",
    ["unknownElement /feature/must/vendor"],
  ],
  [
    "a foreign element that @xmlAny keeps",
    "<open><v:vendor/></open>",
    "/feature/open/eventExtension: missing required value",
    [],
  ],
];

/** Errors that do not keep the parent from being left out with `errors: "report"`. */
const ERRORS_BESIDE: readonly Case[] = [
  [
    "a wrong attribute of the parent",
    ext("<v:vendor/>", 'size="big"'),
    '/feature/extension[0]/@size: expected a number, got "big"',
    ["unknownElement /feature/extension[0]/vendor"],
  ],
  [
    "a wrong element after the member in the parent",
    ext("<v:vendor/><needed>x</needed>"),
    '/feature/extension[0]/needed: expected a number, got "x"',
    ["unknownElement /feature/extension[0]/vendor"],
  ],
  [
    "a wrong element beside a required parent, in the optional one",
    `<wrapper>${ext("<v:vendor/>")}<after>x</after></wrapper>`,
    '/feature/wrapper/after: expected a number, got "x"',
    ["unknownElement /feature/wrapper/extension/vendor"],
  ],
  [
    "two single parents",
    "<one><v:vendor/></one><one><v:vendor/></one>",
    "/feature: expected at most one <one>, found 2",
    [],
  ],
];

const ERRORS: readonly Case[] = [...ERRORS_IN_PARENT, ...ERRORS_BESIDE];

const leaveOut = (options: XmlReadOptions | undefined): XmlReadOptions => ({
  unknownMembers: "leaveOut",
  ...options,
});

const expected = (outcome: Outcome, reports: readonly string[]) =>
  typeof outcome === "string" ? { error: outcome, reports } : { value: outcome, reports };

describe('unknownMembers: "leaveOut"', () => {
  it.each(named(LEFT_OUT))(
    "leaves out the parent of $label",
    ({ content, outcome, reports, options }) => {
      expect(reading(tagged, feature(content), leaveOut(options))).toEqual(
        expected(outcome, reports),
      );
      // Without a callback too.
      expect(tagged("parseFeature", feature(content), leaveOut(options))).toEqual(outcome);
    },
  );

  it.each(named(ERRORS))("rejects $label", ({ content, outcome, reports, options }) => {
    expect(reading(tagged, feature(content), leaveOut(options))).toEqual(
      expected(outcome, reports),
    );
  });

  it("rejects a required parent with no optional one above it", () => {
    const xml = `<strict xmlns="urn:f" ${V}>${ext("<v:vendor/>")}</strict>`;
    expect(reading(tagged, xml, undefined, "parseStrict")).toEqual({
      error: "/strict/extension: missing required value",
      reports: ["unknownElement /strict/extension/vendor"],
    });
  });

  it("reads what is known as before", () => {
    expect(reading(tagged, feature(ext(`${EVENT}<v:vendor/><evnt/>`)))).toEqual({
      value: { extension: [event] },
      reports: [
        "unknownElement /feature/extension[0]/vendor",
        "unknownElement /feature/extension[0]/evnt",
      ],
    });
  });

  it("reads a nil member as null", () => {
    const xml = `<nullOne><eventExtension ${XSI} xsi:nil="true"/><v:vendor/></nullOne>`;
    expect(reading(tagged, feature(xml))).toEqual({
      value: { nullOne: { eventExtension: null } },
      reports: ["unknownElement /feature/nullOne/vendor"],
    });
  });
});

const BOTH: XmlReadOptions = { errors: "report", unknownMembers: "leaveOut" };

/** The cases with both options, or with another one in place of `errors: "report"`. */
const both = (content: string, options?: XmlReadOptions) =>
  reading(tagged, feature(content), { ...BOTH, ...options });

/** The same for a document with a required parent at the root. */
const defaulted = (content: string, options: XmlReadOptions) =>
  reading(
    tagged,
    `<defaulted xmlns="urn:f" ${V}>${content}</defaulted>`,
    options,
    "parseDefaulted",
  );

describe('unknownMembers: "leaveOut" with errors: "report"', () => {
  it.each(named([...LEFT_OUT, ...ERRORS]))(
    "reads the same value for $label as without unknownMembers",
    ({ content, options }) => {
      const { value } = both(content, options);
      expect(value).toBeDefined();
      for (const errors of ["report", "ignore"] as const) {
        expect(both(content, { ...options, errors }).value).toEqual(value);
        for (const parse of [tagged, untagged]) {
          expect(reading(parse, feature(content), { ...options, errors }).value).toEqual(value);
        }
      }
    },
  );

  it.each(named(LEFT_OUT))(
    "reports $label as without errors",
    ({ content, outcome, reports, options }) => {
      expect(both(content, options)).toEqual({ value: outcome, reports });
    },
  );

  it.each(named(ERRORS_IN_PARENT))(
    "reports $label as without unknownMembers",
    ({ content, options }) => {
      const result = both(content, options);
      expect(result).toEqual(reading(tagged, feature(content), { ...options, errors: "report" }));
      expect(result.reports).toContainEqual(expect.stringMatching(/^invalid /));
    },
  );

  it.each([
    [
      "a wrong attribute",
      ext("<v:vendor/>", 'size="big"'),
      ["unknownElement /feature/extension[0]/vendor", "invalid /feature/extension[0]/@size"],
    ],
    [
      "a wrong element",
      ext("<v:vendor/><needed>x</needed>"),
      ["unknownElement /feature/extension[0]/vendor", "invalid /feature/extension[0]/needed"],
    ],
    [
      "a wrong element beside the required parent",
      `<wrapper>${ext("<v:vendor/>")}<after>x</after></wrapper>`,
      ["unknownElement /feature/wrapper/extension/vendor", "invalid /feature/wrapper/after"],
    ],
  ])("reports %s and the foreign member", (_label, content, reports) => {
    const result = both(content);
    expect(result.value).toEqual({});
    expect(result.reports.toSorted()).toEqual(reports.toSorted());
  });

  it("still rejects a required parent with no optional one above it", () => {
    const xml = `<strict xmlns="urn:f" ${V}>${ext("<v:vendor/>")}</strict>`;
    expect(reading(tagged, xml, BOTH, "parseStrict")).toEqual({
      error: "/strict/extension: missing required value",
      reports: ["unknownElement /strict/extension/vendor"],
    });
  });

  describe("where one element is allowed and there are two", () => {
    it.each([
      [
        "an optional parent",
        `<one><v:vendor/></one><one>${EVENT}</one>`,
        { one: event },
        ["unknownElement /feature/one[0]/vendor"],
      ],
      [
        "a required parent",
        `<wrapper>${ext("<v:vendor/>")}${ext(EVENT)}</wrapper>`,
        { wrapper: { extension: event } },
        ["unknownElement /feature/wrapper/extension[0]/vendor"],
      ],
      [
        "a required union",
        `<chosen><slot><v:vendor/></slot><slot>${EVENT}</slot></chosen>`,
        { chosen: { slot: { kind: "slot", ...event } } },
        ["unknownElement /feature/chosen/slot[0]/vendor"],
      ],
    ])("reads the second after a foreign member in %s", (_label, content, value, reports) => {
      expect(both(content)).toEqual({ value, reports });
      expect(both(content, { errors: "ignore" })).toEqual({ value, reports: [] });
    });

    it.each([
      [
        "an optional parent",
        "<one><v:vendor/></one><one><v:vendor/></one>",
        ["unknownElement /feature/one[0]/vendor", "unknownElement /feature/one[1]/vendor"],
      ],
      [
        "a required parent",
        `<wrapper>${ext("<v:vendor/>")}${ext("<v:vendor/>")}</wrapper>`,
        [
          "unknownElement /feature/wrapper/extension[0]/vendor",
          "unknownElement /feature/wrapper/extension[1]/vendor",
        ],
      ],
    ])("leaves out %s with foreign members only", (_label, content, reports) => {
      expect(both(content)).toEqual({ value: {}, reports });
    });

    it("reads another element than the preferred one with a foreign member", () => {
      const content = "<chosen><note/><slot><v:vendor/></slot></chosen>";
      expect(both(content, { preferElements: ["{urn:f}slot"] })).toEqual({
        value: { chosen: { slot: { kind: "note" } } },
        reports: ["unknownElement /feature/chosen/slot/vendor"],
      });
    });

    const NIL = `${XSI} xsi:nil="true"`;
    it.each([
      [
        "a required member",
        `<mustNil><eventExtension ${NIL}/>${EVENT}</mustNil>`,
        { mustNil: { eventExtension: null } },
        "tooMany /feature/mustNil/eventExtension[1]",
      ],
      [
        "a required member with the tag",
        `<nullOne><eventExtension ${NIL}/>${EVENT}</nullOne>`,
        { nullOne: { eventExtension: null } },
        "tooMany /feature/nullOne/eventExtension[1]",
      ],
      [
        "an optional member",
        `<maybeNil ${NIL}/><maybeNil><at>1</at></maybeNil>`,
        { maybeNil: null },
        "tooMany /feature/maybeNil[1]",
      ],
      [
        "a member of a union",
        `<nilOne><extension ${NIL}/>${ext(EVENT)}</nilOne>`,
        { nilOne: { extension: { nil: true } } },
        "tooMany /feature/nilOne/extension[1]",
      ],
    ])("reads the first when it is nil, for %s", (_label, content, value, report) => {
      expect(both(content)).toEqual({ value, reports: [report] });
      expect(both(content, { errors: "ignore" })).toEqual({ value, reports: [] });
    });
  });

  describe("for a member with a @default", () => {
    const DEFAULT = { withDefault: { code: 7 } };
    const FOREIGN = "<withDefault><v:vendor/></withDefault>";

    it("uses the default in an optional parent", () => {
      expect(both(FOREIGN)).toEqual({
        value: DEFAULT,
        reports: [
          "unknownElement /feature/withDefault/vendor",
          "defaultUsed /feature/withDefault/code",
        ],
      });
      expect(both(FOREIGN, { errors: "ignore" })).toEqual({ value: DEFAULT, reports: [] });
    });

    it("uses the default in a required parent at the root", () => {
      expect(defaulted(FOREIGN, BOTH)).toEqual({
        value: DEFAULT,
        reports: [
          "unknownElement /defaulted/withDefault/vendor",
          "defaultUsed /defaulted/withDefault/code",
        ],
      });
      expect(defaulted(FOREIGN, { ...BOTH, errors: "ignore" })).toEqual({
        value: DEFAULT,
        reports: [],
      });
    });

    it("uses the default in an empty parent", () => {
      expect(both("<withDefault/>")).toEqual({
        value: DEFAULT,
        reports: ["defaultUsed /feature/withDefault/code"],
      });
      expect(defaulted("<withDefault/>", BOTH)).toEqual({
        value: DEFAULT,
        reports: ["defaultUsed /defaulted/withDefault/code"],
      });
    });

    it('does not use it with "leaveOut" alone', () => {
      expect(reading(tagged, feature(FOREIGN))).toEqual({
        value: {},
        reports: ["unknownElement /feature/withDefault/vendor"],
      });
      expect(defaulted(FOREIGN, { unknownMembers: "leaveOut" })).toEqual({
        error: "/defaulted/withDefault/code: missing required value",
        reports: ["unknownElement /defaulted/withDefault/vendor"],
      });
    });
  });
});

describe("the default, and types without the tag", () => {
  it.each(named([...LEFT_OUT, ...ERRORS]))("reads $label as before", ({ content, options }) => {
    const before = reading(untagged, feature(content), options ?? {});
    expect(before.error).toBeDefined();
    expect(reading(tagged, feature(content), options ?? {})).toEqual(before);
    expect(reading(tagged, feature(content), { ...options, unknownMembers: "error" })).toEqual(
      before,
    );
    expect(reading(untagged, feature(content), leaveOut(options))).toEqual(before);
  });

  it("has the code for the option only with the tag", () => {
    expect(taggedCode).toContain("unknownMembers");
    expect(untaggedCode).not.toMatch(/unknownMember/i);
  });
});

const extract = async (property: string) => {
  const project = await createTestProject({
    "model.ts": `
/** @xmlRoot r */
export interface R {
${property}
}
export interface A {
/** @xmlKind */
kind: "a";
}
`,
  });
  return project.withProgram(["model.ts"], (program) => {
    const { model, diagnostics } = extractModel(program);
    return {
      fields: model.types.find((type) => type.name === "R")?.fields,
      messages: diagnostics.map((diagnostic) => diagnostic.message),
    };
  });
};

describe("@xmlOpenGroup", () => {
  it("is in the model", async () => {
    const { fields, messages } = await extract("/** @xmlOpenGroup */ \n member: A;");
    expect(messages).toEqual([]);
    expect(fields).toMatchObject([{ property: "member", openGroup: true }]);
    expect((await extract("member: A;")).fields?.[0]).not.toHaveProperty("openGroup");
  });

  it.each([
    ["an optional property", "/** @xmlOpenGroup */\n member?: A;"],
    ["an array", "/** @xmlOpenGroup */\n member: A[];"],
    ["an attribute", "/**\n * @xmlAttribute\n * @xmlOpenGroup\n */\n member: string;"],
    ["a list", "/**\n * @xmlList\n * @xmlOpenGroup\n */\n member: A[];"],
  ])("is an error on %s", async (_label, property) => {
    expect((await extract(property)).messages).toEqual([
      "@xmlOpenGroup requires a property for one element that is not optional",
    ]);
  });
});

it("has a type for the option", () => {
  expectTypeOf<XmlReadOptions["unknownMembers"]>().toEqualTypeOf<
    "error" | "leaveOut" | undefined
  >();
});

import { describe, expect, expectTypeOf, it } from "vitest";

import {
  ATTRIBUTES_KEY,
  ATTRIBUTE_PREFIX,
  TEXT_KEY,
  XmlDataError,
  XmlParseError,
  conformanceCases,
  createElement,
  createText,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
  type ConformanceCase,
  type XmlAdapter,
  type XmlAttributes,
  type XmlDocument,
  type XmlElement,
  type XmlNode,
  type XmlReadOptions,
  type XmlReadReport,
  type XmlReadReportReason,
  type XmlWriteOptions,
  type XmlText,
} from "@xmlez/adapter";

describe("fast-xml-parser preserveOrder shape", () => {
  it("uses fast-xml-parser's default keys", () => {
    expect([ATTRIBUTES_KEY, ATTRIBUTE_PREFIX, TEXT_KEY]).toEqual([":@", "@_", "#text"]);
  });

  it("creates elements as { [tag]: children }", () => {
    expect(createElement("a")).toEqual({ a: [] });
  });

  it("creates elements with prefixed attributes under ':@'", () => {
    expect(createElement("a", { id: "1", "xml:lang": "en" }, [createText("hi")])).toEqual({
      a: [{ "#text": "hi" }],
      ":@": { "@_id": "1", "@_xml:lang": "en" },
    });
  });

  it("omits ':@' when there are no attributes", () => {
    expect(Object.keys(createElement("a", {}))).toEqual(["a"]);
  });

  it("creates text nodes as { '#text': value }", () => {
    expect(createText("x")).toEqual({ "#text": "x" });
  });
});

describe("accessors", () => {
  const element = createElement("p:a", { id: "1" }, [createText("t"), createElement("b")]);

  it("reads the tag name", () => {
    expect(getTagName(element)).toBe("p:a");
  });

  it("reads the children", () => {
    expect(getChildren(element)).toEqual([{ "#text": "t" }, { b: [] }]);
  });

  it("reads attributes without the prefix", () => {
    expect(getAttributes(element)).toEqual({ id: "1" });
    expect(getAttributes(createElement("a"))).toEqual({});
  });

  it("keeps an attribute named __proto__, also in a copy", () => {
    const attributes = getAttributes(createElement("a", JSON.parse('{"__proto__":"1","b":"2"}')));
    expect(Object.entries(attributes)).toEqual([
      ["__proto__", "1"],
      ["b", "2"],
    ]);
    expect(Object.getPrototypeOf(attributes)).toBe(Object.prototype);
    expect(Object.entries(getAttributes(createElement("a", attributes)))).toEqual([
      ["__proto__", "1"],
      ["b", "2"],
    ]);
  });

  it("does not take a name or attributes from what an object inherits", () => {
    const attributes: XmlAttributes = Object.assign(Object.create({ "@_c": "3" }), { "@_b": "2" });
    const inheriting: XmlElement = Object.assign(Object.create({ z: [] }), {
      ":@": attributes,
      a: [],
    });
    expect(getTagName(inheriting)).toBe("a");
    expect(getAttributes(inheriting)).toEqual({ b: "2" });
  });

  it("tells text from elements", () => {
    expect(isXmlText(createText(""))).toBe(true);
    expect(isXmlText(element)).toBe(false);
  });

  it("rejects objects without a tag name", () => {
    expect(() => getTagName({ ":@": {} })).toThrow(/no tag name/);
  });

  it("returns no children for a malformed element", () => {
    expect(getChildren({ ":@": {} })).toEqual([]);
  });
});

describe("XmlParseError", () => {
  it("is an Error with a stable name", () => {
    const error = new XmlParseError("bad xml");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("XmlParseError");
    expect(error.message).toBe("bad xml");
  });

  it("keeps the underlying cause", () => {
    const cause = new Error("inner");
    expect(new XmlParseError("bad xml", { cause }).cause).toBe(cause);
  });
});

describe("XmlDataError", () => {
  it("is an Error that names the location and the reason", () => {
    const error = new XmlDataError("/book/year", 'expected a number, got "soon"');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("XmlDataError");
    expect(error.path).toBe("/book/year");
    expect(error.reason).toBe('expected a number, got "soon"');
    expect(error.message).toBe('/book/year: expected a number, got "soon"');
  });

  it("is not an XmlParseError", () => {
    expect(new XmlDataError("/", "wrong root")).not.toBeInstanceOf(XmlParseError);
  });

  it("has readonly string fields", () => {
    expectTypeOf<XmlDataError["path"]>().toEqualTypeOf<string>();
    expectTypeOf<XmlDataError["reason"]>().toEqualTypeOf<string>();
  });
});

describe("conformanceCases", () => {
  it("has uniquely named cases", () => {
    const names = conformanceCases.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThan(0);
  });
});

describe("types", () => {
  it("models nodes as fast-xml-parser ordered nodes", () => {
    expectTypeOf<XmlNode>().toEqualTypeOf<XmlElement | XmlText>();
    expectTypeOf<XmlText>().toEqualTypeOf<{ readonly "#text": string }>();
    expectTypeOf<XmlElement[":@"]>().toEqualTypeOf<XmlAttributes | undefined>();
    expectTypeOf<XmlAttributes>().toEqualTypeOf<Readonly<Record<`@_${string}`, string>>>();
    expectTypeOf<XmlDocument>().toEqualTypeOf<readonly [XmlElement]>();
  });

  it("accepts literal fast-xml-parser output", () => {
    const document: XmlDocument = [{ a: [{ "#text": "x" }, { b: [] }], ":@": { "@_id": "1" } }];
    expectTypeOf(document).toEqualTypeOf<XmlDocument>();
  });

  it("describes adapters as parse/serialize pairs over documents", () => {
    expectTypeOf<XmlAdapter["parse"]>().toEqualTypeOf<(xml: string) => XmlDocument>();
    expectTypeOf<XmlAdapter["serialize"]>().toEqualTypeOf<(document: XmlDocument) => string>();
  });

  it("models conformance cases as a discriminated union", () => {
    expectTypeOf<ConformanceCase["kind"]>().toEqualTypeOf<"parse" | "reject" | "roundtrip">();
  });
});

describe("XmlReadOptions", () => {
  it("has only optional, read-only options", () => {
    expectTypeOf<XmlReadOptions>().toEqualTypeOf<{
      readonly namespaceAliases?: Readonly<Record<string, string>>;
      readonly booleans?: "exact" | "ignoreCase";
      readonly emptyScalars?: "error" | "absent";
      readonly inexactIntegers?: "error" | "round";
      readonly preferElements?: readonly string[];
      readonly onReport?: (report: XmlReadReport) => void;
      readonly errors?: "throw" | "report" | "ignore";
      readonly unknownMembers?: "error" | "leaveOut";
    }>();
    expectTypeOf<{}>().toExtend<XmlReadOptions>();
  });
});

describe("XmlReadReport", () => {
  it("has the known reasons, and allows for new ones", () => {
    expectTypeOf<XmlReadReportReason>().toEqualTypeOf<
      | "unknownElement"
      | "unknownAttribute"
      | "unknownText"
      | "emptyValue"
      | "notPreferred"
      | "invalid"
      | "tooMany"
      | "defaultUsed"
    >();
    expectTypeOf<XmlReadReportReason>().toExtend<XmlReadReport["reason"]>();
    expectTypeOf<"aLaterReason">().toExtend<XmlReadReport["reason"]>();
    expectTypeOf<XmlReadReport["reason"]>().not.toExtend<XmlReadReportReason>();
  });

  it("has a name only where there is one", () => {
    expectTypeOf<Omit<XmlReadReport, "reason">>().toEqualTypeOf<{
      readonly path: string;
      readonly name?: string;
      readonly message: string;
      readonly error?: XmlDataError;
    }>();
  });
});

describe("XmlWriteOptions", () => {
  it("has only optional, read-only options", () => {
    expectTypeOf<XmlWriteOptions>().toEqualTypeOf<{
      readonly prefixes?: Readonly<Record<string, string>>;
    }>();
    expectTypeOf<{}>().toExtend<XmlWriteOptions>();
  });
});

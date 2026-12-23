/** Replacing elements of a document before it is read. */

import { describe, expect, expectTypeOf, it, vi } from "vitest";

import {
  createElement as el,
  createText,
  getAttributes,
  getChildren,
  isXmlText,
  replaceElements,
  serializeXml,
  type XmlDocument,
  type XmlElement,
  type XmlNames,
  type XmlReplacement,
} from "@xmlez/adapter";

const VENDOR = { "xmlns:v": "urn:vendor" };

/** The first child element with a resolved name. */
function childOf(element: XmlElement, name: string, { nameOf }: XmlNames): XmlElement | undefined {
  return getChildren(element)
    .filter((child): child is XmlElement => !isXmlText(child))
    .find((child) => nameOf(child) === name);
}

/** `<v:wrap v:id="a"><item/></v:wrap>` as `<item id="a"/>`. */
const unwrap: XmlReplacement = (element, names) => {
  const item = childOf(element, "item", names);
  const id = names.attributesOf(element)["{urn:vendor}id"] ?? "none";
  return item && el("item", { ...getAttributes(item), id }, getChildren(item));
};
const UNWRAP = { "{urn:vendor}wrap": unwrap };

const written = (
  root: XmlElement,
  replacements: Readonly<Record<string, XmlReplacement>>,
): string => serializeXml(replaceElements([root], replacements));

describe("replaceElements", () => {
  it("reads an element in the place of another", () => {
    const root = el("order", VENDOR, [
      el("item", { id: "1" }),
      createText("\n"),
      el("v:wrap", { "v:id": "a" }, [
        el("v:origin", {}, [createText("u")]),
        el("item", { x: "2" }, [el("name", {}, [createText("Pen")])]),
      ]),
      el("item", { id: "3" }),
    ]);
    expect(written(root, UNWRAP)).toBe(
      '<order xmlns:v="urn:vendor"><item id="1"/>\n<item x="2" id="a"><name>Pen</name></item><item id="3"/></order>',
    );
  });

  it("does not change the document it is given", () => {
    const root = el("order", VENDOR, [el("v:wrap", { "v:id": "a" }, [el("item")])]);
    const before = structuredClone(root);
    replaceElements([root], UNWRAP);
    expect(root).toEqual(before);
  });

  it("returns the same elements where nothing is replaced", () => {
    const same = el("list", {}, [el("item")]);
    const root = el("order", VENDOR, [same, el("v:wrap", {}, [el("item")])]);
    const [order] = replaceElements([root], UNWRAP);
    expect(getChildren(order)[0]).toBe(same);
    expect(replaceElements([same], UNWRAP)[0]).toBe(same);
    expect(replaceElements([root], {})[0]).toBe(root);
  });

  it("can replace the root", () => {
    expect(written(el("old", { a: "1" }), { old: (e) => el("new", getAttributes(e)) })).toBe(
      '<new a="1"/>',
    );
  });

  it("leaves an element as it is with undefined, or itself", () => {
    const root = el("order", VENDOR, [el("v:wrap", VENDOR)]);
    expect(replaceElements([root], UNWRAP)[0]).toBe(root);
    expect(replaceElements([root], { "{urn:vendor}wrap": (e) => e })[0]).toBe(root);
  });

  it("calls the function once for each element, in the order of the document", () => {
    const seen = vi.fn<(id: string | undefined) => void>();
    const root = el("r", {}, [
      el("a", { id: "1" }, [el("a", { id: "2" })]),
      el("b", {}, [el("a", { id: "3" })]),
    ]);
    replaceElements([root], {
      a: (element) => {
        seen(getAttributes(element)["id"]);
        return undefined;
      },
    });
    // Innermost first.
    expect(seen.mock.calls).toEqual([["2"], ["1"], ["3"]]);
  });
});

describe("the names of elements to replace", () => {
  it("are found with any prefix", () => {
    const item = el("item");
    for (const wrap of [
      el("q:wrap", { "xmlns:q": "urn:vendor", "q:id": "a" }, [item]),
      el("x.y:wrap", { "xmlns:x.y": "urn:vendor", "x.y:id": "a" }, [item]),
    ]) {
      expect(written(el("order", {}, [wrap]), UNWRAP)).toContain('id="a"/>');
    }
  });

  it("are found in a default namespace, where a child can leave it", () => {
    const wrap = el("wrap", { xmlns: "urn:vendor" }, [el("item", { xmlns: "" })]);
    expect(written(el("order", {}, [wrap]), UNWRAP)).toBe(
      '<order><item xmlns="" id="none"/></order>',
    );
  });

  it("are not found in another namespace, or in none", () => {
    for (const root of [
      el("r", { "xmlns:v": "urn:else" }, [el("v:wrap", {}, [el("item")])]),
      el("r", {}, [el("wrap", {}, [el("item")])]),
      // Declared again further inside, and only beside it.
      el("r", VENDOR, [el("v:wrap", { "xmlns:v": "urn:else" }, [el("item")])]),
      el("r", {}, [el("a", VENDOR), el("v:wrap", {}, [el("item")])]),
    ]) {
      expect(replaceElements([root], UNWRAP)[0]).toBe(root);
    }
  });

  it("are without a namespace only when the element has none", () => {
    const rename = { a: () => el("b") };
    expect(written(el("a"), rename)).toBe("<b/>");
    expect(written(el("a", { xmlns: "" }), rename)).toBe('<b xmlns=""/>');
    expect(written(el("a", { xmlns: "urn:x" }), rename)).toBe('<a xmlns="urn:x"/>');
  });

  it("are as written when the prefix is not declared", () => {
    expect(written(el("v:a"), { "v:a": () => el("b") })).toBe("<b/>");
    expect(written(el("v:a"), { a: () => el("b") })).toBe("<v:a/>");
  });

  it("are not mistaken for what every object inherits", () => {
    const root = el("constructor", {}, [el("toString", { valueOf: "1" }), el("__proto__")]);
    expect(replaceElements([root], {})[0]).toBe(root);
    expect(replaceElements([root], UNWRAP)[0]).toBe(root);
    expect(written(root, { __proto__x: unwrap, toString: () => el("b") })).toBe(
      "<constructor><b/><__proto__/></constructor>",
    );
  });
});

/** The resolved names of the elements with a name, and of all that is in them. */
const namesIn = (root: XmlElement, name: string): [unknown, unknown][] => {
  const found: [unknown, unknown][] = [];
  replaceElements([root], {
    [name]: (element, { nameOf, attributesOf }) => {
      const add = (node: XmlElement): void => {
        found.push([nameOf(node), attributesOf(node)]);
        getChildren(node).forEach((child) => {
          if (!isXmlText(child)) {
            add(child);
          }
        });
      };
      add(element);
      return undefined;
    },
  });
  return found;
};

describe("the names a replacement gets", () => {
  it("are resolved for the element and all that is in it", () => {
    const root = el("r", { "xmlns:a": "urn:a", xmlns: "urn:d" }, [
      el("a:x", { id: "1", "a:id": "2", "xml:lang": "en", "none:id": "3" }, [
        el("y", { "xmlns:a": "urn:b", "a:id": "4" }, [el("a:z", { "a:id": "5" })]),
      ]),
    ]);
    expect(namesIn(root, "{urn:a}x")).toEqual([
      [
        "{urn:a}x",
        {
          // An attribute without a prefix is in no namespace.
          id: "1",
          "{urn:a}id": "2",
          "{http://www.w3.org/XML/1998/namespace}lang": "en",
          "none:id": "3",
        },
      ],
      ["{urn:d}y", { "{urn:b}id": "4" }],
      ["{urn:b}z", { "{urn:b}id": "5" }],
    ]);
  });

  it("are read in the scope of the replaced element for one the function made", () => {
    const names: string[] = [];
    replaceElements([el("r", VENDOR, [el("v:a", { "xmlns:w": "urn:w" })])], {
      "{urn:vendor}a": (_element, { nameOf }) => {
        names.push(nameOf(el("v:new")), nameOf(el("w:new")), nameOf(el("new")));
        return undefined;
      },
    });
    expect(names).toEqual(["{urn:vendor}new", "{urn:w}new", "new"]);
  });
});

const fail = (): never => {
  throw new RangeError("no");
};

describe("a replacement", () => {
  it("gets what the replaced element declares, and its own declarations come first", () => {
    const wrap = el(
      "v:wrap",
      { ...VENDOR, "xmlns:p": "urn:outer", "xmlns:q": "urn:q", "v:id": "a", other: "x" },
      [el("p:item", { "xmlns:p": "urn:inner", "q:k": "1" })],
    );
    const [root] = replaceElements([wrap], {
      "{urn:vendor}wrap": (element, names) => childOf(element, "{urn:inner}item", names),
    });
    expect(getAttributes(root)).toEqual({
      "xmlns:v": "urn:vendor",
      "xmlns:p": "urn:inner",
      "xmlns:q": "urn:q",
      "q:k": "1",
    });
  });

  it("has content that is replaced already", () => {
    const root = el("order", VENDOR, [
      el("v:wrap", { "v:id": "a" }, [
        el("item", {}, [el("v:wrap", { "v:id": "b" }, [el("item")])]),
      ]),
    ]);
    expect(written(root, UNWRAP)).toBe(
      '<order xmlns:v="urn:vendor"><item id="a"><item id="b"/></item></order>',
    );
  });

  it("is not replaced again, so that nothing loops", () => {
    expect(written(el("r", {}, [el("a")]), { a: (element) => el("a", {}, [element]) })).toBe(
      "<r><a><a/></a></r>",
    );
    expect(written(el("a"), { a: () => el("b"), b: () => el("a") })).toBe("<b/>");
  });

  it("can throw", () => {
    expect(() => replaceElements([el("a")], { a: fail })).toThrow(new RangeError("no"));
  });
});

describe("types", () => {
  it("are those of a document and its elements", () => {
    expectTypeOf(replaceElements).toEqualTypeOf<
      (document: XmlDocument, replacements: Readonly<Record<string, XmlReplacement>>) => XmlDocument
    >();
    expectTypeOf<XmlReplacement>().toEqualTypeOf<
      (element: XmlElement, names: XmlNames) => XmlElement | undefined
    >();
    expectTypeOf<XmlNames>().toEqualTypeOf<{
      readonly nameOf: (element: XmlElement) => string;
      readonly attributesOf: (element: XmlElement) => Readonly<Record<string, string>>;
    }>();
  });
});

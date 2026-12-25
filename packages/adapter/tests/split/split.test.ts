/** Splitting a document: where documents end, and what each of them has. */

import { describe, expect, expectTypeOf, it } from "vitest";

import {
  splitXml,
  XmlParseError,
  type XmlContinued,
  type XmlInput,
  type XmlSlice,
  type XmlStart,
} from "@xmlez/adapter";

import { attempt, chunks, newContent, roles, split } from "./helpers.js";

const GPX = roles(["gpx", "trk", "trkseg", "rte"], ["trkpt", "rtept", "wpt"]);
const C = roles(["c", "g"], ["p"]);

const xmlOf = (slices: readonly XmlSlice[]): string[] => slices.map(({ xml }) => xml);
const beforeOf = (slice: XmlSlice | undefined): unknown =>
  slice?.continued.map(({ name, before }) => [name, Object.fromEntries(before)]);

/** The names of the containers that go on, for each document. */
async function names(xml: string, batchSize: number): Promise<unknown> {
  const slices = await split([xml], GPX, { batchSize });
  return slices.map(({ continued }) => continued.map(({ name }) => name));
}

/** What `roleOf` gets for each element. */
async function seen(xml: string): Promise<XmlStart[]> {
  const starts: XmlStart[] = [];
  await split([xml], (element) => {
    starts.push(element);
    return "enter";
  });
  return starts;
}

describe("splitXml", () => {
  it("has the types of the proposal", () => {
    expectTypeOf(splitXml).returns.toEqualTypeOf<AsyncGenerator<XmlSlice, void, undefined>>();
    expectTypeOf<ReadableStream<Uint8Array>>().toExtend<XmlInput>();
    expectTypeOf<ReadableStream<string>>().toExtend<XmlInput>();
    expectTypeOf<NonNullable<Response["body"]>>().toExtend<XmlInput>();
    expectTypeOf<AsyncIterable<Uint8Array>>().toExtend<XmlInput>();
    expectTypeOf<readonly string[]>().toExtend<XmlInput>();
    expectTypeOf<ReadableStream<number>>().not.toExtend<XmlInput>();
    expectTypeOf<XmlContinued["before"]>().toEqualTypeOf<ReadonlyMap<string, number>>();
  });

  it("gives one document for a source that is not longer than a batch", async () => {
    const xml = '<?xml version="1.0"?>\n<c><k/><p>1</p><p>2</p></c>\n';
    expect(await split([xml], C)).toEqual([
      { xml, continued: [], line: 1, column: 1, bodyIndex: 0 },
    ]);
  });

  it("gives one document for a root that is not entered", async () => {
    const xml = "<c><p>1</p><p>2</p></c>";
    for (const role of ["part", "keep"] as const) {
      expect(xmlOf(await split([xml], () => role, { batchSize: 1 }))).toEqual([xml]);
    }
  });

  it("ends a document before the first start tag after a full batch", async () => {
    const slices = await split(["<c>\n<p>1</p><p>2</p>\n <p>3</p></c>"], C, { batchSize: 10 });
    expect(slices).toEqual([
      { xml: "<c>\n<p>1</p></c>", continued: [], line: 1, column: 1, bodyIndex: 0 },
      {
        xml: "<c><p>2</p>\n </c>",
        continued: [{ name: "c", kept: 0, before: new Map([["p", 1]]) }],
        line: 2,
        column: 9,
        bodyIndex: 3,
      },
      {
        xml: "<c><p>3</p></c>",
        continued: [{ name: "c", kept: 0, before: new Map([["p", 2]]) }],
        line: 3,
        column: 2,
        bodyIndex: 3,
      },
    ]);
  });

  it("tells one container that goes on from two that look the same", async () => {
    const one = await split(["<gpx><trk><trkseg><trkpt/><trkpt/></trkseg></trk></gpx>"], GPX, {
      batchSize: 26,
    });
    const two = await split(
      ["<gpx><trk><trkseg><trkpt/></trkseg><trkseg><trkpt/></trkseg></trk></gpx>"],
      GPX,
      { batchSize: 35 },
    );
    const second = "<gpx><trk><trkseg><trkpt/></trkseg></trk></gpx>";
    expect(xmlOf(one)).toEqual([second, second]);
    expect(xmlOf(two)).toEqual([second, second]);
    expect(beforeOf(one[1])).toEqual([
      ["gpx", {}],
      ["trk", {}],
      ["trkseg", { trkpt: 1 }],
    ]);
    expect(beforeOf(two[1])).toEqual([
      ["gpx", {}],
      ["trk", { trkseg: 1 }],
    ]);
  });

  it("names the container that goes on, in both orders", async () => {
    expect(await names("<gpx><rte><rtept/><rtept/></rte><trk/></gpx>", 18)).toEqual([
      [],
      ["gpx", "rte"],
    ]);
    expect(await names("<gpx><trk/><rte><rtept/></rte></gpx>", 11)).toEqual([[], ["gpx"]]);
    expect(await names("<gpx><rte/><trk><trkseg/></trk></gpx>", 11)).toEqual([[], ["gpx"]]);
  });

  it("repeats what is kept at the start of a container, and counts it apart", async () => {
    const xml = "<c><k>a</k> <t/><p>1</p><k>b</k><p>2</p><p>3</p></c>";
    const slices = await split([xml], C, { batchSize: 1 });
    expect(xmlOf(slices)).toEqual([
      "<c><k>a</k> <t/><p>1</p></c>",
      "<c><k>a</k><t/><k>b</k></c>",
      "<c><k>a</k><t/><p>2</p></c>",
      "<c><k>a</k><t/><p>3</p></c>",
    ]);
    expect(slices.map(({ continued }) => continued[0]?.kept)).toEqual([undefined, 2, 2, 2]);
    expect(beforeOf(slices[3])).toEqual([["c", { p: 2, k: 1 }]]);
    expect(newContent(slices).join("")).toBe(xml);
  });

  it("never ends a document between a container and its first part or container", async () => {
    const xml = "<c><k/><g><k/> <g><p/><p/></g></g><g><k/><k/></g><g/><p/></c>";
    const slices = await split([xml], C, { batchSize: 1 });
    expect(newContent(slices)).toEqual([
      "<c><k/><g><k/> <g><p/>",
      "<p/></g></g>",
      "<g><k/><k/></g>",
      "<g/>",
      "<p/></c>",
    ]);
  });

  it("keeps empty containers, and what comes after the parts of one that is not the last", async () => {
    const xml = "<c><g/><g></g><g><p/><k>end</k></g><g><p/></g></c>";
    const slices = await split([xml], C, { batchSize: 1 });
    expect(newContent(slices)).toEqual([
      "<c><g/>",
      "<g></g>",
      "<g><p/>",
      "<k>end</k></g>",
      "<g><p/></g></c>",
    ]);
    expect(beforeOf(slices[3])).toEqual([
      ["c", { g: 2 }],
      ["g", { p: 1 }],
    ]);
  });

  it("leaves text and entities in a container where they are", async () => {
    const xml = "<!DOCTYPE c [<!ENTITY m '<p/>'>]><c>text<p/>&m;<p/></c>";
    const slices = await split([xml], C, { batchSize: 1 });
    expect(newContent(slices)[0]).toMatch(/<c>text<p\/>&m;$/);
    expect(newContent(slices).join("")).toBe(xml);
  });

  it("does not take what looks like a tag for one", async () => {
    const odd =
      "<!-- <p> > --><![CDATA[<p>]]]]><?i <p a='?> <p a=\"<'>\" b='\"/>'><!-- </p> --><![CDATA[</p>]]><?i </p> ?></p>";
    const xml = `<!DOCTYPE c SYSTEM ">" [<!-- ]> ' --><?i ]> ?><!ENTITY a "]>">]><c>${odd}${odd}</c>`;
    const whole = await split([xml], C, { batchSize: 1 });
    expect(newContent(whole)).toHaveLength(2);
    expect(newContent(whole).join("")).toBe(xml);
    for (const size of [1, 2, 3, 7]) {
      expect(await split(chunks(xml, size), C, { batchSize: 1 })).toEqual(whole);
    }
  });
});

describe("what is before the root", () => {
  it("is in the first document, and only the DOCTYPE in later ones", async () => {
    const xml = '<?xml version="1.0"?>\n<!-- c -->\n<!DOCTYPE c>\n<c><p/><p/></c>';
    expect(xmlOf(await split([xml], C, { batchSize: 1 }))).toEqual([
      '<?xml version="1.0"?>\n<!-- c -->\n<!DOCTYPE c>\n<c><p/></c>',
      "<!DOCTYPE c><c><p/></c>",
    ]);
  });

  it("never ends a document, however long it is", async () => {
    const comment = `<!-- ${"licence ".repeat(50)} -->`;
    const slices = await split([`${comment}<c><p/><p/></c>`], C, { batchSize: 20 });
    expect(slices[0]?.xml).toBe(`${comment}<c><p/></c>`);
  });
});

describe("what roleOf gets", () => {
  it("is the resolved name, the attributes and the containers", async () => {
    const calls: unknown[] = [];
    await split(
      [
        '<a:c xmlns:a="urn:a" xmlns="urn:d" a:x = "1"\n y=\'2\'><g xmlns=""><p/></g><p><q/></p></a:c>',
      ],
      (element, parents) => {
        calls.push([element.name, parents.map(({ name }) => name)]);
        return element.name.endsWith("p") ? "part" : "enter";
      },
    );
    expect(calls).toEqual([
      ["{urn:a}c", []],
      ["g", ["{urn:a}c"]],
      ["p", ["{urn:a}c", "g"]],
      ["{urn:d}p", ["{urn:a}c"]],
    ]);
    const [root] = await seen("<c a:x = \"1\"\n y='2>'/>");
    expect(root).toEqual({ name: "c", attributes: { "a:x": "1", y: "2>" } });
  });

  it("has the name as written when a prefix is not declared", async () => {
    expect((await seen("<trk><foo:bar>1</foo:bar></trk>"))[1]?.name).toBe("foo:bar");
  });

  it("has entities resolved, also in a namespace", async () => {
    const starts = await seen(
      `<!DOCTYPE c [<!-- <!ENTITY ns "no"> --><!ENTITY ns "urn:&s;"><!ENTITY s 'c'><!ENTITY s "later"><!ENTITY amp2 "&#38;#38;">]>
      <c xmlns="&ns;" a="&lt;&#65;&#x42;&amp;lt;&quot;&apos;&gt;" b="&amp2;"/>`,
    );
    expect(starts[0]).toEqual({
      name: "{urn:c}c",
      attributes: { xmlns: "urn:c", a: "<AB&lt;\"'>", b: "&" },
    });
  });

  it("has a value as written when an entity in it cannot be resolved", async () => {
    for (const value of ["a &foo; &lt; b", "a & b", "&#x110000;", "&#0;", "&ext;", "&self;"]) {
      const xml = `<!DOCTYPE c [<!ENTITY ext SYSTEM "x"><!ENTITY self "&self;">]><c a="${value}"/>`;
      expect((await seen(xml))[0]?.attributes["a"]).toBe(value);
      await expect(seen(xml.replace(" a=", " xmlns:a="))).rejects.toThrow(XmlParseError);
    }
  });

  it("has nested entities up to 100,000 characters", async () => {
    const declared = ["1234567890", ...Array.from({ length: 8 }, (_, i) => `&e${i};`.repeat(10))]
      .map((value, index) => `<!ENTITY e${index} "${value}">`)
      .join("");
    const attribute = async (name: string): Promise<string | undefined> =>
      (await seen(`<!DOCTYPE c [${declared}]><c a="${name}"/>`))[0]?.attributes["a"];
    expect(await attribute("&e4;")).toHaveLength(100_000);
    expect(await attribute("&e4;1")).toBe("&e4;1");
    expect(await attribute("&e8;")).toBe("&e8;");
    await expect(seen(`<!DOCTYPE c [${declared}]><c xmlns="&e8;"/>`)).rejects.toThrow(
      XmlParseError,
    );
  });

  it("does not run out of stack with a long chain of entities", async () => {
    const chain = Array.from({ length: 50_000 }, (_, i) => `<!ENTITY e${i} "&e${i + 1};">`).join(
      "",
    );
    expect((await seen(`<!DOCTYPE c [${chain}]><c a="&e0;"/>`))[0]?.attributes["a"]).toBe("&e0;");
  });
});

describe("errors", () => {
  it.each([
    ["cut off in a container", "<c><p/>"],
    ["cut off in a part", "<c><p>"],
    ["cut off in a tag", "<c><p"],
    ["cut off after <", "<c><p/></c><"],
    ["cut off in a comment", "<c/><!-- "],
    ["a wrong end tag", "<c><g></c></g>"],
    ["an end tag without a start", "</c>"],
    ["an end tag after the root", "<c/></c>"],
    ["two roots", "<c/><c/>"],
    ["two roots that are not entered", "<p/><p/>"],
    ["a tag without a name", "<c>< p/></c>"],
    ["an empty document", ""],
    ["no root", "<?xml version='1.0'?><!-- c -->"],
  ])("%s", async (_, xml) => {
    await expect(split([xml], C)).rejects.toThrow(XmlParseError);
    await expect(split(chunks(xml, 1), C)).rejects.toThrow(XmlParseError);
  });

  it("come after the documents before them, with the place", async () => {
    const { slices, error } = await attempt(["<c><p/>\n<p/></g></c>"], C, { batchSize: 7 });
    expect(xmlOf(slices)).toEqual(["<c><p/>\n</c>"]);
    expect(error).toContain("line 2, column 5");
  });
});

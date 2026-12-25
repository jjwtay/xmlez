/** `maxDocumentSize`: what counts for it, and that chunks make no difference. */

import { describe, expect, it } from "vitest";

import { attempt, chunks, roles, split } from "./helpers.js";

const C = roles(["c", "g"], ["p"]);
const MB = 1_000_000;
const inC = (content: string): string => `<c>${content}</c>`;
const names = (count: number): string =>
  Array.from({ length: count }, (_, i) => `<n${i}/>`).join("");
const anyPart: typeof C = ({ name }) => (/^[cg]$/.test(name) ? "enter" : "part");

/** The number of documents, none of which is much longer than a batch. */
async function small(content: string): Promise<number> {
  const slices = await split([inC(content)], C);
  expect(Math.max(...slices.map(({ xml }) => xml.length))).toBeLessThan(70_000);
  return slices.length;
}

describe("without a limit", () => {
  it("cuts everything that can be cut, and gives the rest as it is", async () => {
    expect(await small("<p>123</p>".repeat(100_000))).toBe(16);
    expect(await small("<g></g>".repeat(100_000))).toBe(11);
    expect(await small("<p/><p/>" + "<!-- c --><p/>".repeat(50_000))).toBe(11);
    for (const content of [
      "<k>x</k>".repeat(20_000),
      `<!--${"x".repeat(MB)}-->`,
      `<p>${"x".repeat(MB)}</p>`,
    ]) {
      expect(await split([inC(content)], C)).toHaveLength(1);
    }
  });
});

describe("with a limit", () => {
  const maxDocumentSize = 100_000;

  it.each([
    ["many kept elements", inC("<k>x</k>".repeat(20_000))],
    ["many comments", inC("<p/><!-- x -->" + "<!-- x -->".repeat(20_000))],
    ["one long comment", inC(`<!--${"x".repeat(MB)}-->`)],
    ["one long part", inC(`<p>${"x".repeat(MB)}</p>`)],
    ["one long tag", inC(`<p a="${"x".repeat(MB)}"/>`)],
    ["a long DOCTYPE", `<!DOCTYPE c [<!--${"x".repeat(MB)}-->]><c/>`],
  ])("%s: an error, before the end has arrived", async (_, xml) => {
    let read = 0;
    const input = (function* () {
      for (const chunk of chunks(xml, 1000)) {
        read += chunk.length;
        yield chunk;
      }
    })();
    const { slices, error } = await attempt(input, C, { maxDocumentSize });
    expect(slices).toEqual([]);
    expect(error).toMatch(/^XmlParseError: .*maxDocumentSize/);
    expect(read).toBeLessThanOrEqual(maxDocumentSize + 1000);
  });

  it("allows small content of any length", async () => {
    for (const element of ["<p>123</p>", "<g></g>"]) {
      const xml = inC(element.repeat(50_000));
      expect((await attempt([xml], C, { maxDocumentSize })).error).toBeUndefined();
    }
  });

  it("counts the different names in open containers, and not those in closed ones", async () => {
    const open = await attempt([inC(names(50_000))], anyPart, {
      batchSize: 10_000,
      maxDocumentSize,
    });
    expect(open.error).toContain("maxDocumentSize");
    expect(open.slices.length).toBeGreaterThan(0);
    const closed = Array.from({ length: 50 }, () => `<g>${names(1000)}</g>`).join("");
    expect(
      (await attempt([inC(closed)], anyPart, { batchSize: 10_000, maxDocumentSize })).error,
    ).toBeUndefined();
    expect(
      (await split([inC(names(50_000))], anyPart)).at(-1)?.continued[0]?.before.size,
    ).toBeGreaterThan(40_000);
  });

  it("counts the end tags that are added, and is an error for exactly one character more", async () => {
    const xml = "<c><p>1</p><p>2</p></c>";
    const run = (max: number): Promise<{ readonly error: string | undefined }> =>
      attempt([xml], C, { batchSize: 11, maxDocumentSize: max });
    // The second document has 15 characters, and `p` in `before`.
    expect((await run(16)).error).toBeUndefined();
    expect((await run(15)).error).toContain("maxDocumentSize");
  });

  it("is not switched off by a limit that is not a number", async () => {
    const { error } = await attempt(["<c/>"], anyPart, { maxDocumentSize: Number.NaN });
    expect(error).toContain("maxDocumentSize");
  });
});

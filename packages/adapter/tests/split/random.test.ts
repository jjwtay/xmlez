/** Random documents: nothing is lost, repeated or counted wrongly, whatever the chunks are. */

import { describe, expect, it } from "vitest";

import type { XmlContinued, XmlSlice } from "@xmlez/adapter";

import { attempt, chunks, newContent, roles, split } from "./helpers.js";

const ROLES = roles(["c", "g", "h"], ["p", "q"]);

/** A repeatable source of numbers below `max`. */
function randomFrom(seed: number): (max: number) => number {
  let state = seed + 1;
  return (max) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % max;
  };
}

/** A document in which `i` is the index of an element among its siblings with the same name. */
function documentFrom(random: (max: number) => number): string {
  const pick = (from: readonly string[]): string => from[random(from.length)] ?? "";
  const element = (name: string, index: number, depth: number): string => {
    if (random(4) === 0) {
      return `<${name} i="${index}"/>`;
    }
    const content = /[cgh]/.test(name)
      ? children(depth + 1)
      : pick(["", "text", "<x>1</x>", "<p><p/></p>", "<!-- </p> -->", "<![CDATA[</k>]]>"]);
    return `<${name} i="${index}">${content}</${name}>`;
  };
  const children = (depth: number): string => {
    const counts = new Map<string, number>();
    let content = "";
    for (let left = random(7); left > 0; left--) {
      const name = pick(depth > 3 ? ["p", "k"] : ["g", "h", "p", "q", "k", "t"]);
      const index = counts.get(name) ?? 0;
      counts.set(name, index + 1);
      content +=
        element(name, index, depth) + pick(["", "", "\n", " text ", "<!-- <p> -->", "<?i ?>"]);
    }
    return content;
  };
  return `${pick(["", '<?xml version="1.0"?>\n', "<!-- <c> -->"])}${pick(["", "<!DOCTYPE c [<!ENTITY a '>'>]>"])}<c i="0">${children(0)}</c>${pick(["", "\n", "<!-- end -->"])}`;
}

interface Open {
  readonly counts: Map<string, number>;
  seen: number;
  readonly entry: XmlContinued | undefined;
}

/** Checks `i` of the elements directly in containers with `before` and `kept`. */
function checkIndexes({ xml, continued }: XmlSlice): void {
  const open: Open[] = [{ counts: new Map(), seen: 0, entry: undefined }];
  let going = 0;
  let inside = 0;
  const clean = xml.replaceAll(/<!--.*?-->|<!\[CDATA\[.*?\]\]>|<!DOCTYPE.*?\]>/g, "");
  for (const [, end, name = "", index, empty] of clean.matchAll(
    /<(\/?)([a-z])(?: i="(\d+)")?(\/?)>/g,
  )) {
    if (end === "/") {
      if (inside > 0) {
        inside--;
      } else {
        open.pop();
      }
      continue;
    }
    const parent = open.at(-1);
    if (inside === 0 && parent !== undefined) {
      const position = parent.counts.get(name) ?? 0;
      parent.counts.set(name, position + 1);
      parent.seen += 1;
      const { entry } = parent;
      const repeated = entry !== undefined && parent.seen <= entry.kept;
      const before = repeated ? 0 : (entry?.before.get(name) ?? 0);
      expect(`${name} ${position + before}`).toBe(`${name} ${index}`);
    }
    if (empty === "/") {
      continue;
    }
    if (inside > 0 || !/[cgh]/.test(name)) {
      inside++;
    } else {
      // The containers that go on are the first ones, from the root.
      const goesOn = going === open.length - 1 && going < continued.length;
      open.push({ counts: new Map(), seen: 0, entry: goesOn ? continued[going] : undefined });
      going += goesOn ? 1 : 0;
    }
  }
}

describe("random documents", () => {
  it("can be joined again, with the right places and indexes", async () => {
    for (let seed = 0; seed < 1500; seed++) {
      const random = randomFrom(seed);
      const xml = documentFrom(random);
      const batchSize = 1 + random(80);
      const slices = await split(chunks(xml, 1 + random(40)), ROLES, { batchSize });
      const contents = newContent(slices);
      expect(contents.join("")).toBe(xml);
      let offset = 0;
      for (const [index, slice] of slices.entries()) {
        const lines = xml.slice(0, offset).split("\n");
        expect([slice.line, slice.column]).toEqual([lines.length, (lines.at(-1)?.length ?? 0) + 1]);
        offset += contents[index]?.length ?? 0;
        checkIndexes(slice);
      }
    }
  });

  it("give the same documents and errors for any chunks", async () => {
    let errors = 0;
    for (let seed = 0; seed < 1000; seed++) {
      const random = randomFrom(seed);
      const whole = documentFrom(random);
      // Some are cut off, so that there are errors of both kinds.
      const xml = random(3) === 0 ? whole.slice(0, random(whole.length)) : whole;
      const options = { batchSize: 1 + random(60), maxDocumentSize: 60 + random(150) };
      const expected = await attempt([xml], ROLES, options);
      errors += expected.error === undefined ? 0 : 1;
      for (const { xml: document } of expected.slices) {
        expect(document.length).toBeLessThanOrEqual(options.maxDocumentSize);
      }
      expect(await attempt(chunks(xml, 1), ROLES, options)).toEqual(expected);
      expect(await attempt(chunks(xml, 7), ROLES, options)).toEqual(expected);
    }
    expect(errors).toBeGreaterThan(200);
    expect(errors).toBeLessThan(900);
  });
});

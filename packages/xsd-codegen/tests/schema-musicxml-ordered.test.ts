/** Reads and writes scores with a parser of the MusicXML schema that keeps every order it can. */

import { beforeAll, describe, expect, it } from "vitest";

import {
  GENERATE_TIMEOUT,
  expectRoundTrip,
  generateParser,
  type PublishedParser,
} from "./published.js";

describe("MusicXML with ordered types", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    parser = await generateParser("musicxml/musicxml.xsd", { ordered: ["*"] });
  }, GENERATE_TIMEOUT);

  it("has no warning about an order", () => {
    expect(parser.warnings.filter((warning) => warning.includes("the order of"))).toEqual([]);
  });

  it.each([
    "01e-Pitches-ParenthesizedAccidentals",
    "11a-TimeSignatures",
    "11d-TimeSignatures-ComplexMultiple",
    "13c-KeySignatures-NonTraditional",
    "21d-Chords-SchubertStabatMater",
    "24a-GraceNotes",
  ])("writes %s back in its order", async (name) => {
    const file = `musicxml/documents/${name}.musicxml`;
    expect(await expectRoundTrip(parser, "ScorePartwise", file)).toEqual([]);
  });
});

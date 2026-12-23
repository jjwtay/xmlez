/** Reads and writes scores with the parser of the MusicXML schema. */

import { beforeAll, describe, expect, it } from "vitest";

import {
  GENERATE_TIMEOUT,
  expectRoundTrip,
  generateParser,
  type PublishedParser,
  rejection,
} from "./published.js";

/**
 * Elements whose children are written back in another order, since they are in
 * a repeated sequence, or in more than one place of the schema.
 */
const OUT_OF_ORDER: Readonly<Record<string, readonly string[]>> = {
  "11a-TimeSignatures": ["note"],
  "11d-TimeSignatures-ComplexMultiple": ["time"],
  "13c-KeySignatures-NonTraditional": ["key"],
};

describe("MusicXML", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    parser = await generateParser("musicxml/musicxml.xsd");
  }, GENERATE_TIMEOUT);

  it.each([
    "01e-Pitches-ParenthesizedAccidentals",
    "11a-TimeSignatures",
    "11d-TimeSignatures-ComplexMultiple",
    "12a-Clefs",
    "13b-KeySignatures-ChurchModes",
    "13c-KeySignatures-NonTraditional",
    "21d-Chords-SchubertStabatMater",
    "23a-Tuplets",
    "24a-GraceNotes",
    "31a-Directions",
  ])("writes back %s", async (name) => {
    const options = { unordered: OUT_OF_ORDER[name] ?? [] };
    const file = `musicxml/documents/${name}.musicxml`;
    expect(await expectRoundTrip(parser, "ScorePartwise", file, options)).toEqual([]);
  });

  it.each([
    ["41g-PartNoId", "/score-partwise/part[0]/@id: missing required value"],
    [
      "75b-Accordion",
      '/score-partwise/part[0]/measure[0]/direction[1]/direction-type[0]/accordion-registration/accordion-middle: expected a number, got ""',
    ],
  ])("rejects the invalid %s, naming the place", async (name, message) => {
    const file = `musicxml/invalid/${name}.invalid.musicxml`;
    expect(await rejection(parser, "ScorePartwise", file)).toMatchObject({ message });
  });
});

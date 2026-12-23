/** Reads and writes parts of workbooks with the parser of the SpreadsheetML schema. */

import { beforeAll, describe, expect, it } from "vitest";

import {
  GENERATE_TIMEOUT,
  expectRoundTrip,
  generateParser,
  type PublishedParser,
} from "./published.js";

describe("SpreadsheetML", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    parser = await generateParser("office/sml.xsd");
  }, GENERATE_TIMEOUT);

  it.each([
    ["Workbook", "RegularAutoFilter-workbook"],
    ["Worksheet", "InsertColumns-worksheet"],
    ["StyleSheet", "InsertColumns-styles"],
  ])("writes back the %s %s", async (root, name) => {
    expect(await expectRoundTrip(parser, root, `office/excel/${name}.xml`)).toEqual([]);
  });
});

/** Reads and writes a Word document with a parser that keeps the order in tables. */

import { beforeAll, describe, expect, it } from "vitest";

import {
  GENERATE_TIMEOUT,
  expectRoundTrip,
  generateParser,
  type PublishedParser,
} from "./published.js";

const MATH = "http://schemas.openxmlformats.org/officeDocument/2006/math";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const EXTENSIONS: readonly string[] = [
  "http://schemas.openxmlformats.org/markup-compatibility/2006",
  "http://schemas.microsoft.com/office/word/2010/wordml",
];

describe("WordprocessingML with an ordered table", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    parser = await generateParser("office/wml.xsd", {
      kindPrefixes: { [MATH]: "m" },
      ordered: [`{${WORD}}CT_Tbl`],
    });
  }, GENERATE_TIMEOUT);

  it("writes a table back in its order, without a warning", async () => {
    expect(parser.warnings.filter((warning) => warning.includes('"CT_Tbl"'))).toEqual([]);
    const file = "office/word/blk-paras-and-tables-document.xml";
    await expectRoundTrip(parser, "Document", file, { ignored: EXTENSIONS });
  });
});

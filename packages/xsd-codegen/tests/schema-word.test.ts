/** Reads and writes parts of Word documents with the parser of the WordprocessingML schema. */

import { beforeAll, describe, expect, it } from "vitest";

import {
  GENERATE_TIMEOUT,
  expectRoundTrip,
  generateParser,
  type PublishedParser,
} from "./published.js";

const MATH = "http://schemas.openxmlformats.org/officeDocument/2006/math";

/** Extensions of the format that the schema does not have. Word lets a program ignore them. */
const EXTENSIONS: readonly string[] = [
  "http://schemas.openxmlformats.org/markup-compatibility/2006",
  "http://schemas.microsoft.com/office/word/2010/wordml",
];

describe("WordprocessingML", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    // Text and math have elements of the same names, such as `r` and `t`.
    parser = await generateParser("office/wml.xsd", { kindPrefixes: { [MATH]: "m" } });
  }, GENERATE_TIMEOUT);

  it.each([
    // The rows of a table are written before its properties: `CT_Tbl` has
    // elements, such as bookmarks, in more than one place.
    ["Document", "blk-paras-and-tables-document", ["tbl"]],
    ["Document", "comments-rich-para-document", []],
    ["Document", "hdr-header-footer-document", []],
    ["Document", "par-hyperlinks-document", []],
    ["Styles", "doc-default-styles", []],
  ])("writes back the %s %s, and reports the extensions", async (root, name, unordered) => {
    const reports = await expectRoundTrip(parser, root, `office/word/${name}.xml`, {
      unordered,
      ignored: EXTENSIONS,
    });
    expect(reports.length).toBeGreaterThan(0);
    for (const report of reports) {
      expect(EXTENSIONS.some((namespace) => report.includes(`{${namespace}}`))).toBe(true);
    }
  });

  it("warns that the order in a table is not kept", () => {
    expect(parser.warnings.filter((warning) => warning.includes('"CT_Tbl"'))).toEqual([
      expect.stringContaining("the order of an element with more than one place"),
    ]);
  });
});

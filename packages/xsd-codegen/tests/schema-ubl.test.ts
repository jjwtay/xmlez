/** Reads and writes business documents with the parser of the UBL 2.1 schemas. */

import { beforeAll, describe, expect, it } from "vitest";

import {
  GENERATE_TIMEOUT,
  expectRoundTrip,
  generateParser,
  type PublishedParser,
} from "./published.js";

describe("UBL 2.1", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    parser = await generateParser("ubl/ubl.xsd");
  }, GENERATE_TIMEOUT);

  it.each([
    ["Invoice", "UBL-Invoice-2.0-Enveloped"],
    ["Invoice", "UBL-Invoice-2.1-Example"],
    ["Order", "UBL-Order-2.1-Example"],
    ["CreditNote", "UBL-CreditNote-2.1-Example"],
  ])("writes back the %s %s", async (root, name) => {
    expect(await expectRoundTrip(parser, root, `ubl/documents/${name}.xml`)).toEqual([]);
  });
});

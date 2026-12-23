/** Reads and writes parts of presentations with the parser of the PresentationML schema. */

import { beforeAll, describe, expect, it } from "vitest";

import {
  GENERATE_TIMEOUT,
  expectRoundTrip,
  generateParser,
  type PublishedParser,
} from "./published.js";

describe("PresentationML", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    parser = await generateParser("office/pml.xsd");
  }, GENERATE_TIMEOUT);

  it.each([
    ["Presentation", "cht-plot-props-presentation"],
    ["SldMaster", "cht-legend-props-slideMaster1"],
    ["Sld", "cht-chart-type-slide2"],
    ["Sld", "dml-fill-slide1"],
  ])("writes back the %s %s", async (root, name) => {
    expect(await expectRoundTrip(parser, root, `office/powerpoint/${name}.xml`)).toEqual([]);
  });
});

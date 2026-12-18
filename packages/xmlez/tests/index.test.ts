import { describe, expect, expectTypeOf, it } from "vitest";

import * as xmlez from "../src/index.js";

describe("xmlez public API", () => {
  it("exposes the package version", () => {
    expect(xmlez.VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("types VERSION as a string", () => {
    expectTypeOf(xmlez.VERSION).toEqualTypeOf<string>();
  });
});

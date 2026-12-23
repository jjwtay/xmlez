/** Generates parsers for the WSDL and SOAP schemas, and reads a WSDL document. */

import { describe, expect, it } from "vitest";

import { GENERATE_TIMEOUT, expectRoundTrip, generateParser } from "./published.js";

describe("web services", () => {
  it(
    "writes back a WSDL 1.1 document",
    async () => {
      const parser = await generateParser("wsdl/wsdl.xsd");
      expect(await expectRoundTrip(parser, "Definitions", "wsdl/hello_world.wsdl")).toEqual([]);
    },
    GENERATE_TIMEOUT,
  );

  it.each(["soap-1.1", "soap-1.2"])(
    "generates a parser from the schema of %s",
    async (name) => {
      const { module, warnings } = await generateParser(`soap/${name}.xsd`);
      expect(warnings).toEqual([]);
      expect(module.fn("parseEnvelope")).toBeTypeOf("function");
    },
    GENERATE_TIMEOUT,
  );
});

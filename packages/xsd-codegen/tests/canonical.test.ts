/** Checks the canonical form that the tests compare documents by. */

import { describe, expect, it } from "vitest";

import { canonicalDocument } from "./canonical.js";

describe("canonical form", () => {
  it("ignores prefixes, attribute order, formatting and comments", () => {
    expect(
      canonicalDocument(`<k:a xmlns:k="urn:k" y="2" x="1">
        <!-- note -->
        <k:b>  one
          two </k:b>
      </k:a>`),
    ).toEqual(canonicalDocument(`<a xmlns="urn:k" x="1" y="2"><b>one two</b></a>`));
  });

  it("reads booleans and numbers as values", () => {
    expect(canonicalDocument("<a><b>1</b><c>2.5e-3</c><d>1.50</d></a>")).toEqual(
      canonicalDocument("<a><b>true</b><c>0.0025</c><d>1.5</d></a>"),
    );
  });

  it("tells apart names, namespaces, attributes, text and order", () => {
    const base = canonicalDocument(`<a xmlns="urn:k" x="1"><b>t</b><c/></a>`);
    for (const other of [
      `<z xmlns="urn:k" x="1"><b>t</b><c/></z>`,
      `<a xmlns="urn:other" x="1"><b>t</b><c/></a>`,
      `<a xmlns="urn:k" x="2"><b>t</b><c/></a>`,
      `<a xmlns="urn:k" x="1"><b>u</b><c/></a>`,
      `<a xmlns="urn:k" x="1"><c/><b>t</b></a>`,
      `<a xmlns="urn:k" x="1"><b>t</b></a>`,
    ]) {
      expect(canonicalDocument(other)).not.toEqual(base);
    }
  });

  it("compares the children of listed elements by name", () => {
    expect(canonicalDocument("<a><c/><b>1</b></a>", { unordered: ["a"] })).toEqual(
      canonicalDocument("<a><b>1</b><c/></a>", { unordered: ["a"] }),
    );
  });

  it("leaves out ignored namespaces, and where the schema is", () => {
    expect(
      canonicalDocument(
        `<a xmlns:x="urn:x" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" x:b="1"
          xsi:schemaLocation="urn:a a.xsd"><x:c/><d/></a>`,
        { ignored: ["urn:x"] },
      ),
    ).toEqual(canonicalDocument("<a><d/></a>"));
  });
});

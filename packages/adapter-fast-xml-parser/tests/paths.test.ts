/** The adapter does not let fast-xml-parser make strings of paths, which nothing uses. */

import { XMLParser } from "fast-xml-parser";
import { expect, it, vi } from "vitest";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

const XML = '<a x="1"><b y="&lt;">text</b><b/><![CDATA[c]]></a>';

/** What fast-xml-parser keeps the current path in, which makes a string of it on demand. */
function pathPrototype(): { toString(): string } {
  let prototype: unknown;
  new XMLParser({
    preserveOrder: true,
    jPath: false,
    updateTag: (name, path) => {
      prototype = Object.getPrototypeOf(path);
      return name;
    },
  }).parse(XML);
  if (typeof prototype !== "object" || prototype === null) {
    throw new Error("fast-xml-parser gave no path");
  }
  return prototype;
}

it("makes no strings of paths", () => {
  const toString = vi.spyOn(pathPrototype(), "toString");
  try {
    // With the default options there are some, so the spy is in the right place.
    new XMLParser({ preserveOrder: true }).parse(XML);
    expect(toString).toHaveBeenCalled();
    toString.mockClear();
    fastXmlParserAdapter.parse(XML);
    expect(toString).not.toHaveBeenCalled();
  } finally {
    toString.mockRestore();
  }
});

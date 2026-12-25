/** The XML files in the repository give the same trees as with fast-xml-parser. */

import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import {
  createElement,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
  type XmlNode,
} from "@xmlez/adapter";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { saxAdapter } from "@xmlez/adapter-sax";

const packages = fileURLToPath(new URL("../..", import.meta.url));
/** Well-formed, but fast-xml-parser rejects an `<!ATTLIST>` with a list of values in the DOCTYPE. */
const REJECTED = "dtd/tests/fixtures/wms/capabilities_1_0_0.xml";
const files = globSync("*/tests/fixtures/**/*.{xml,xsd,kml,gpx,gml}", { cwd: packages })
  .filter((file) => file !== REJECTED)
  .toSorted();

/** `node` with a space for each line break and tab in attribute values, which only sax changes. */
function withSpaces(node: XmlNode): XmlNode {
  if (isXmlText(node)) return node;
  const attributes = Object.entries(getAttributes(node)).map(([name, value]) => [
    name,
    value.replaceAll(/[\t\n]/g, " "),
  ]);
  return createElement(
    getTagName(node),
    Object.fromEntries(attributes),
    getChildren(node).map(withSpaces),
  );
}

it("finds the files", () => {
  expect(files.length).toBeGreaterThan(50);
});

it.each(files)("%s", (file) => {
  const xml = readFileSync(`${packages}/${file}`, "utf8");
  const [expected] = fastXmlParserAdapter.parse(xml);
  expect(saxAdapter.parse(xml)).toEqual([withSpaces(expected)]);
});

it("reads a file that fast-xml-parser rejects", () => {
  const xml = readFileSync(`${packages}/${REJECTED}`, "utf8");
  expect(() => fastXmlParserAdapter.parse(xml)).toThrow('Invalid attribute type: "(0"');
  expect(getTagName(saxAdapter.parse(xml)[0])).toBe("WMT_MS_Capabilities");
});

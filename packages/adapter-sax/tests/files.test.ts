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
const files = globSync("*/tests/fixtures/**/*.{xml,xsd,kml,gpx,gml}", {
  cwd: packages,
}).toSorted();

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

/** Generated parsers with an adapter that replaces elements before they are read. */

import {
  type XmlAdapter,
  type XmlReplacement,
  createElement,
  getAttributes,
  getChildren,
  isXmlText,
  replaceElements,
} from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { generateFromProgram } from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const MODEL = `
import type { XmlNode } from "@xmlez/adapter";
/** @xmlRoot order */
export interface Order {
  /** @xmlElement item */
  items?: Item[];
  raw?: Raw;
}
export interface Item {
  /** @xmlAttribute */
  id: string;
  name?: string;
  count?: number;
}
export interface Raw {
  /** @xmlAny */
  nodes?: XmlNode[];
}
`;

/** The item in a vendor's wrapper, with the wrapper's id; what else is in the wrapper goes along. */
const bundled: XmlReplacement = (element, { nameOf, attributesOf }) => {
  const children = getChildren(element);
  const item = children.find((child) => !isXmlText(child) && nameOf(child) === "item");
  return item === undefined || isXmlText(item)
    ? undefined
    : createElement(
        "item",
        { ...getAttributes(item), id: attributesOf(element)["{urn:vendor}id"] ?? "" },
        [...getChildren(item), ...children.filter((child) => child !== item)],
      );
};

const lenient: XmlAdapter = {
  parse: (xml) => replaceElements(adapter.parse(xml), { "{urn:vendor}bundledItem": bundled }),
  serialize: (document) => adapter.serialize(document),
};

let parse: (xml: string, use: XmlAdapter, options?: object) => unknown;
let build: (value: unknown) => string;

beforeAll(async () => {
  const project = await createTestProject({ "model.ts": MODEL });
  const { code, diagnostics } = project.withProgram(["model.ts"], (program) =>
    generateFromProgram(program, { outFile: project.file("model.xml.ts") }),
  );
  expect(diagnostics).toEqual([]);
  await project.write("model.xml.ts", code);
  const module = await project.load("model.xml.ts");
  parse = (xml, use, options) => module.fn("parseOrder")(xml, use, options);
  build = (value) => String(module.fn("buildOrder")(value, adapter));
}, 60_000);

const orderOf = (content: string): string => `<order xmlns:v="urn:vendor">${content}</order>`;
const BUNDLED =
  '<v:bundledItem v:id="a"><v:origin>u</v:origin><item><name>Pen</name></item></v:bundledItem>';

describe("replaceElements with a generated parser", () => {
  it("reads an element that the types do not have", () => {
    const xml = orderOf(`<item id="1"/>${BUNDLED}<item id="3"/>`);
    expect(parse(xml, adapter)).toEqual({ items: [{ id: "1" }, { id: "3" }] });
    const order = parse(xml, lenient);
    expect(order).toEqual({ items: [{ id: "1" }, { id: "a", name: "Pen" }, { id: "3" }] });
    expect(build(order)).toBe(
      '<order><item id="1"/><item id="a"><name>Pen</name></item><item id="3"/></order>',
    );
  });

  it("reports what the replacement has and the types do not", () => {
    const reports: string[] = [];
    const onReport = ({ reason, path }: { reason: string; path: string }): number =>
      reports.push(`${reason} ${path}`);
    parse(orderOf(`<item id="1"/>${BUNDLED}`), lenient, { onReport });
    expect(reports).toEqual(["unknownElement /order/item[1]/origin"]);
  });

  it("has errors with the path of the replacement", () => {
    const xml = orderOf('<v:bundledItem v:id="a"><item><count>x</count></item></v:bundledItem>');
    expect(() => parse(xml, lenient)).toThrow("/order/item[0]/count: expected a number");
  });

  it("also replaces in raw content", () => {
    const order = parse(orderOf(`<raw>${BUNDLED}</raw>`), lenient);
    expect(JSON.stringify(order)).toContain('"item"');
    expect(JSON.stringify(order)).not.toContain("bundledItem");
  });
});

/** Generates a parser for the XHTML 1.0 Strict schema, and reads a page. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { beforeAll, describe, expect, it } from "vitest";

import { canonicalDocument } from "./canonical.js";
import { GENERATE_TIMEOUT, generateParser, type PublishedParser } from "./published.js";

const PAGE = `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en" lang="en">
  <head><title>A page</title></head>
  <body>
    <h1 id="top">Text with <em>emphasis</em>, and <a href="#top">a link</a>.</h1>
    <p class="x">One<br/>two <strong>three <code>four</code></strong> five.</p>
    <ul><li>First</li><li>Second <b>bold</b> text</li></ul>
    <form action="/">
      <p>
        <select name="s"><option value="1">One</option><option>Two</option></select>
        <textarea rows="2" cols="3">Some text</textarea>
        <button value="b">Go <b>on</b></button>
      </p>
    </form>
    <table><tr><th>A</th><td>1 <i>2</i></td></tr></table>
  </body>
</html>`;

describe("XHTML 1.0 Strict", () => {
  let parser: PublishedParser;

  beforeAll(async () => {
    parser = await generateParser("xhtml/xhtml1-strict.xsd");
  }, GENERATE_TIMEOUT);

  it("reads a page, and writes it back with all of its text", () => {
    const reports: unknown[] = [];
    const page = parser.module.fn("parseHtml")(PAGE, adapter, {
      onReport: (report: unknown) => reports.push(report),
    });
    expect(reports).toEqual([]);
    const written = String(parser.module.fn("buildHtml")(page, adapter));
    expect(canonicalDocument(written)).toEqual(canonicalDocument(PAGE));
  });

  it("has the text of an option beside its value", () => {
    const option = '<option xmlns="http://www.w3.org/1999/xhtml" value="1">One</option>';
    expect(parser.module.fn("parseOption")(option, adapter)).toMatchObject({
      value: "1",
      valueText: "One",
    });
  });
});

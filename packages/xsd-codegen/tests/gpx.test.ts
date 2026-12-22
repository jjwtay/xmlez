/** Reads and writes GPX documents with the parsers generated from the GPX 1.0 and 1.1 schemas. */

import { readFile } from "node:fs/promises";

import { XmlDataError } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { generate } from "@xmlez/xml-docs";
import { beforeAll, describe, expect, it } from "vitest";

import { generateTypesFromXsd, type CodegenResult } from "@xmlez/xsd-codegen";

import { STRICT_OPTIONS, createTestProject, type LoadedModule } from "./helpers.js";

const GPX_10 = "http://www.topografix.com/GPX/1/0";
const GPX_11 = "http://www.topografix.com/GPX/1/1";

/** GPX 1.0 has its metadata on the root, and other namespaces' elements beside its own. */
const XML_10 = `<gpx xmlns="${GPX_10}" xmlns:x="urn:x" version="1.0" creator="xmlez">
  <name>Trip</name>
  <email>ada@example.com</email>
  <url>https://example.com/trip</url>
  <time>2026-01-02T03:04:05Z</time>
  <bounds minlat="42.1" minlon="-71.5" maxlat="42.9" maxlon="-71"/>
  <wpt lat="42.438878" lon="-71.119277">
    <ele>44.5</ele>
    <name>Start</name>
    <fix>3d</fix>
    <sat>7</sat>
    <dgpsid>1023</dgpsid>
    <x:color>red</x:color>
  </wpt>
  <rte>
    <name>Route</name>
    <number>1</number>
    <rtept lat="42.5" lon="-71.2"/>
  </rte>
  <trk>
    <name>Track</name>
    <trkseg>
      <trkpt lat="42.6" lon="-71.3"><course>90.5</course><speed>1.25</speed></trkpt>
      <trkpt lat="42.7" lon="-71.4"/>
    </trkseg>
    <trkseg/>
  </trk>
</gpx>`;

const VALUE_10 = {
  kind: "gpx",
  version: "1.0",
  creator: "xmlez",
  name: "Trip",
  email: "ada@example.com",
  url: "https://example.com/trip",
  time: "2026-01-02T03:04:05Z",
  bounds: { minlat: 42.1, minlon: -71.5, maxlat: 42.9, maxlon: -71 },
  wpt: [
    { lat: 42.438878, lon: -71.119277, ele: 44.5, name: "Start", fix: "3d", sat: 7, dgpsid: 1023 },
  ],
  rte: [{ name: "Route", number: 1, rtept: [{ lat: 42.5, lon: -71.2 }] }],
  trk: [
    {
      name: "Track",
      trkseg: [
        {
          trkpt: [
            { lat: 42.6, lon: -71.3, course: 90.5, speed: 1.25 },
            { lat: 42.7, lon: -71.4 },
          ],
        },
        {},
      ],
    },
  ],
};

/** GPX 1.1 moved the metadata, links and other namespaces' elements into elements of their own. */
const XML_11 = `<gpx xmlns="${GPX_11}" xmlns:x="urn:x" version="1.1" creator="xmlez">
  <metadata>
    <name>Trip</name>
    <author>
      <name>Ada</name>
      <email id="ada" domain="example.com"/>
      <link href="https://example.com/ada"/>
    </author>
    <copyright author="Ada"><year>2026</year></copyright>
    <link href="https://example.com/a"><text>A</text></link>
    <link href="https://example.com/b"/>
    <time>2026-01-02T03:04:05Z</time>
    <bounds minlat="42.1" minlon="-71.5" maxlat="42.9" maxlon="-71"/>
  </metadata>
  <wpt lat="42.438878" lon="-71.119277">
    <ele>44.5</ele>
    <name>Start</name>
    <link href="https://example.com/start"/>
    <fix>3d</fix>
    <sat>7</sat>
    <dgpsid>1023</dgpsid>
    <extensions><x:color>red</x:color></extensions>
  </wpt>
  <rte>
    <number>1</number>
    <type>walk</type>
    <rtept lat="42.5" lon="-71.2"/>
  </rte>
  <trk>
    <name>Track</name>
    <trkseg>
      <trkpt lat="42.6" lon="-71.3"><ele>1</ele></trkpt>
      <trkpt lat="42.7" lon="-71.4"/>
    </trkseg>
    <trkseg/>
  </trk>
</gpx>`;

const VALUE_11 = {
  kind: "gpx",
  version: "1.1",
  creator: "xmlez",
  metadata: {
    name: "Trip",
    author: {
      name: "Ada",
      email: { id: "ada", domain: "example.com" },
      link: { href: "https://example.com/ada" },
    },
    copyright: { author: "Ada", year: "2026" },
    link: [{ href: "https://example.com/a", text: "A" }, { href: "https://example.com/b" }],
    time: "2026-01-02T03:04:05Z",
    bounds: { minlat: 42.1, minlon: -71.5, maxlat: 42.9, maxlon: -71 },
  },
  wpt: [
    {
      lat: 42.438878,
      lon: -71.119277,
      ele: 44.5,
      name: "Start",
      link: [{ href: "https://example.com/start" }],
      fix: "3d",
      sat: 7,
      dgpsid: 1023,
    },
  ],
  rte: [{ number: 1, type: "walk", rtept: [{ lat: 42.5, lon: -71.2 }] }],
  trk: [
    {
      name: "Track",
      trkseg: [
        {
          trkpt: [
            { lat: 42.6, lon: -71.3, ele: 1 },
            { lat: 42.7, lon: -71.4 },
          ],
        },
        {},
      ],
    },
  ],
};

const VERSIONS = [
  {
    version: "1.0",
    fixture: "gpx-1.0.xsd",
    namespace: GPX_10,
    otherNamespace: GPX_11,
    xml: XML_10,
    value: VALUE_10,
  },
  {
    version: "1.1",
    fixture: "gpx.xsd",
    namespace: GPX_11,
    otherNamespace: GPX_10,
    xml: XML_11,
    value: VALUE_11,
  },
] as const;

describe.each(VERSIONS)(
  "the GPX $version schema",
  ({ version, fixture, namespace, otherNamespace, xml, value }) => {
    let types: CodegenResult;
    let typeErrors: readonly string[];
    let gpxModule: LoadedModule;

    const parse = (text: string): unknown => gpxModule.fn("parseGpx")(text, adapter);
    const build = (gpx: unknown): string => String(gpxModule.fn("buildGpx")(gpx, adapter));

    beforeAll(async () => {
      types = await generateTypesFromXsd(`${namespace}/gpx.xsd`, {
        adapter,
        load: () => readFile(new URL(`fixtures/${fixture}`, import.meta.url), "utf8"),
      });
      const project = await createTestProject({ "gpx.ts": types.code });
      const parser = generate({
        files: [project.file("gpx.ts")],
        outFile: project.file("gpx.xml.ts"),
        compilerOptions: STRICT_OPTIONS,
      });
      expect(parser.diagnostics).toEqual([]);
      await project.write("gpx.xml.ts", parser.code);
      typeErrors = project.typeErrors(["gpx.ts", "gpx.xml.ts"]);
      gpxModule = await project.load("gpx.xml.ts");
    }, 60_000);

    it("generates types and a parser that type-check, without warnings", () => {
      expect(types.diagnostics).toEqual([]);
      expect(typeErrors).toEqual([]);
    });

    it("reads a document with waypoints, a route and a track", () => {
      expect(parse(xml)).toMatchObject(value);
    });

    it("writes back what it read", () => {
      const gpx = parse(xml);
      const written = build(gpx);
      expect(parse(written)).toEqual(gpx);
      expect(written).toContain(">red</x:color>");
    });

    /** A document with one waypoint. */
    const waypoint = (attributes: string, content = "", uri: string = namespace): string =>
      `<gpx xmlns="${uri}" version="${version}" creator="c"><wpt ${attributes}>${content}</wpt></gpx>`;

    it.each([
      [`lat="1"`, "", "/gpx/wpt[0]/@lon", "missing required value"],
      [`lat="north" lon="2"`, "", "/gpx/wpt[0]/@lat", 'expected a number, got "north"'],
      [`lat="1" lon="2"`, "<ele>high</ele>", "/gpx/wpt[0]/ele", 'expected a number, got "high"'],
      [
        `lat="1" lon="2"`,
        "<fix>4d</fix>",
        "/gpx/wpt[0]/fix",
        'expected one of "none", "2d", "3d", "dgps", "pps", got "4d"',
      ],
    ])("rejects <wpt %s>%s, naming the place", (attributes, content, path, reason) => {
      let thrown: unknown;
      try {
        parse(waypoint(attributes, content));
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(XmlDataError);
      expect(thrown).toMatchObject({ path, reason });
    });

    it("rejects a document of the other version, which has another namespace", () => {
      expect(parse(waypoint(`lat="1" lon="2"`))).toMatchObject({ wpt: [{ lat: 1, lon: 2 }] });
      expect(() => parse(waypoint(`lat="1" lon="2"`, "", otherNamespace))).toThrow(XmlDataError);
    });
  },
);

describe("other namespaces' elements in GPX 1.0", () => {
  it("are written where the schema has them, before the points and segments", async () => {
    const { code, diagnostics } = await generateTypesFromXsd(`${GPX_10}/gpx.xsd`, {
      adapter,
      load: () => readFile(new URL("fixtures/gpx-1.0.xsd", import.meta.url), "utf8"),
    });
    expect(diagnostics).toEqual([]);
    const project = await createTestProject({ "gpx.ts": code });
    const parser = generate({
      files: [project.file("gpx.ts")],
      outFile: project.file("gpx.xml.ts"),
      compilerOptions: STRICT_OPTIONS,
    });
    await project.write("gpx.xml.ts", parser.code);
    const module = await project.load("gpx.xml.ts");
    const color = `<x:color xmlns:x="urn:x">red</x:color>`;
    const content = [
      `<gpx:rte><gpx:number>1</gpx:number>${color}<gpx:rtept lat="1" lon="2"/></gpx:rte>`,
      `<gpx:trk><gpx:number>1</gpx:number>${color}<gpx:trkseg/></gpx:trk>`,
    ].join("");
    const xml = `<gpx:gpx xmlns:gpx="${GPX_10}" version="1.0" creator="c">${content}</gpx:gpx>`;
    expect(module.fn("buildGpx")(module.fn("parseGpx")(xml, adapter), adapter)).toBe(xml);
  });
});

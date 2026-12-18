import { readFileSync } from "node:fs";

import { DOMParser } from "@xmldom/xmldom";
import { createDomParserAdapter } from "@xmlez/adapter-domparser";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import {
  XSD_NAMESPACE,
  buildSchema,
  findXsd11Features,
  parseSchema,
  type Schema,
  type SchemaContent,
} from "@xmlez/xsd";

/**
 * The OGC KML 2.2 schema, a real-world XSD 1.0 schema written in the default
 * namespace. Source: https://schemas.opengis.net/kml/2.2.0/ogckml22.xsd
 */
const KML_XSD = readFileSync(new URL("fixtures/ogckml22.xsd", import.meta.url), "utf8");

const adapters = [
  ["fast-xml-parser", fastXmlParserAdapter],
  ["domparser", createDomParserAdapter({ DOMParser })],
] as const;

/** Finds a top-level component by kind and name. */
function named(schema: Schema, kind: string, name: string): SchemaContent | undefined {
  return schema.content.find((item) => item.kind === kind && "name" in item && item.name === name);
}

/** Counts the XSD components in a parsed schema by `kind`. */
function countKinds(value: unknown, counts: Record<string, number> = {}): Record<string, number> {
  if (Array.isArray(value)) {
    for (const item of value) {
      countKinds(item, counts);
    }
  } else if (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    typeof value.kind === "string"
  ) {
    counts[value.kind] = (counts[value.kind] ?? 0) + 1;
    for (const child of Object.values(value)) {
      countKinds(child, counts);
    }
  }
  return counts;
}

describe.each(adapters)("the OGC KML 2.2 schema with the %s adapter", (_name, adapter) => {
  const schema = parseSchema(KML_XSD, adapter);

  it("reads the schema attributes and namespace declarations", () => {
    expect(schema).toMatchObject({
      kind: "schema",
      targetNamespace: "http://www.opengis.net/kml/2.2",
      elementFormDefault: "qualified",
      version: "2.2.0",
      otherAttributes: {
        xmlns: XSD_NAMESPACE,
        "xmlns:kml": "http://www.opengis.net/kml/2.2",
        "xmlns:atom": "http://www.w3.org/2005/Atom",
        "xmlns:xal": "urn:oasis:names:tc:ciq:xsdschema:xAL:2.0",
      },
    });
  });

  it("reads every component", () => {
    // Counted independently from the raw XML.
    expect(countKinds(schema)).toEqual({
      schema: 1,
      annotation: 11,
      appinfo: 1,
      documentation: 11,
      import: 2,
      element: 565,
      complexType: 67,
      complexContent: 52,
      simpleContent: 2,
      extension: 54,
      restriction: 17,
      sequence: 64,
      choice: 5,
      any: 2,
      attribute: 15,
      attributeGroup: 2,
      simpleType: 20,
      list: 2,
      union: 1,
      enumeration: 34,
      minInclusive: 5,
      maxInclusive: 5,
      length: 1,
    });
    expect(schema.content).toHaveLength(360);
  });

  it("reads top-level declarations in document order", () => {
    expect(schema.content.slice(0, 4)).toEqual([
      {
        kind: "annotation",
        items: [
          { kind: "appinfo", content: [{ "#text": "ogckml22.xsd 2008-01-23" }] },
          {
            kind: "documentation",
            content: [
              {
                "#text":
                  "XML Schema Document for OGC KML version 2.2. Copyright (c)\n      2008 Open Geospatial Consortium.\n    ",
              },
            ],
          },
        ],
      },
      {
        kind: "import",
        namespace: "http://www.w3.org/2005/Atom",
        schemaLocation: "atom-author-link.xsd",
      },
      {
        kind: "import",
        namespace: "urn:oasis:names:tc:ciq:xsdschema:xAL:2.0",
        schemaLocation: "http://docs.oasis-open.org/election/external/xAL.xsd",
      },
      {
        kind: "simpleType",
        name: "anglepos90Type",
        derivation: {
          kind: "restriction",
          base: "double",
          facets: [
            { kind: "minInclusive", value: "0.0" },
            { kind: "maxInclusive", value: "90.0" },
          ],
        },
      },
    ]);
  });

  it("reads named components", () => {
    expect(named(schema, "element", "kml")).toEqual({
      kind: "element",
      name: "kml",
      type: "kml:KmlType",
      annotation: {
        kind: "annotation",
        items: [
          {
            kind: "documentation",
            content: [{ "#text": "\n\n      <kml> is the root element.\n\n      " }],
          },
        ],
      },
    });
    expect(named(schema, "complexType", "KmlType")).toEqual({
      kind: "complexType",
      name: "KmlType",
      final: "#all",
      particle: {
        kind: "sequence",
        particles: [
          { kind: "element", ref: "kml:NetworkLinkControl", minOccurs: 0 },
          { kind: "element", ref: "kml:AbstractFeatureGroup", minOccurs: 0 },
          {
            kind: "element",
            ref: "kml:KmlSimpleExtensionGroup",
            minOccurs: 0,
            maxOccurs: "unbounded",
          },
          {
            kind: "element",
            ref: "kml:KmlObjectExtensionGroup",
            minOccurs: 0,
            maxOccurs: "unbounded",
          },
        ],
      },
      attributes: [{ kind: "attribute", name: "hint", type: "string" }],
    });
    expect(named(schema, "element", "Placemark")).toEqual({
      kind: "element",
      name: "Placemark",
      type: "kml:PlacemarkType",
      substitutionGroup: "kml:AbstractFeatureGroup",
    });
    expect(named(schema, "complexType", "PlacemarkType")).toMatchObject({
      final: "#all",
      content: {
        kind: "complexContent",
        derivation: {
          kind: "extension",
          base: "kml:AbstractFeatureType",
          particle: { kind: "sequence", particles: [{ ref: "kml:AbstractGeometryGroup" }, {}, {}] },
        },
      },
    });
    expect(named(schema, "simpleType", "altitudeModeEnumType")).toEqual({
      kind: "simpleType",
      name: "altitudeModeEnumType",
      derivation: {
        kind: "restriction",
        base: "string",
        facets: [
          { kind: "enumeration", value: "clampToGround" },
          { kind: "enumeration", value: "relativeToGround" },
          { kind: "enumeration", value: "absolute" },
        ],
      },
    });
    expect(named(schema, "simpleType", "colorType")).toMatchObject({
      derivation: {
        kind: "restriction",
        base: "hexBinary",
        facets: [{ kind: "length", value: 4 }],
      },
    });
  });

  it("uses no XSD 1.1 features", () => {
    expect(findXsd11Features(schema)).toEqual([]);
  });

  it("round-trips through buildSchema", () => {
    expect(parseSchema(buildSchema(schema, adapter), adapter)).toEqual({
      ...schema,
      otherAttributes: { "xmlns:xs": XSD_NAMESPACE, ...schema.otherAttributes },
    });
  });
});

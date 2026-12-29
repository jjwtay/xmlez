# Introduction

xmlez is a set of TypeScript packages for working with XML through types
instead of node trees.

XML is still the format of a lot of data you may need to read or write:
map and GPS formats such as KML and GPX, build files such as Maven's POM,
sitemaps, feeds, SOAP services and signatures. Reading it usually means
walking a DOM and casting strings by hand. xmlez generates that code for you
from a description of the document, and the description is TypeScript.

## How it works

Everything goes through **annotated TypeScript types**:

```ts
/** @xmlRoot book */
export interface Book {
  /** @xmlAttribute */
  id: string;
  title: string;
  /** @xmlElement year */
  published?: number;
}
```

- **[xml-docs](/packages/xml-docs)** reads the annotations with the
  TypeScript compiler and generates a module with `parseBook` and
  `buildBook`. The generated code is plain TypeScript you can read, with
  no runtime reflection. It checks required values, numbers, booleans and
  string literal unions, and reports errors with the path to the problem,
  such as `/book/year: expected a number, got "soon"`.
- **[xsd-codegen](/packages/xsd-codegen)** writes those annotated types for
  you from an XML Schema. Run xml-docs on its output to get a parser for
  documents that follow the schema.
- **[dtd](/packages/dtd)** converts a DTD to an XML Schema, for older formats
  that have nothing else. Run xsd-codegen on its output.
- **[xsd](/packages/xsd)** reads and writes XML Schema documents as typed
  objects, loads whole schema sets, and writes schemas back from annotated
  TypeScript.

Generated parsers do their XML work through an
**[adapter](/guide/adapters)**, a two-method interface (`parse` and
`serialize`) over a plain-object tree. You choose the XML engine:
fast-xml-parser, the faster sax, or the browser's own `DOMParser`.

## What you can build

- A typed parser and builder for your own XML format, from interfaces you
  write.
- Types and a parser for a published format (KML, GPX, a SOAP service's
  messages) from its XML Schema.
- A JSON Schema for the same data, generated from the same types, with the
  XSD's ranges, lengths and patterns.
- An XML Schema for types you designed in TypeScript.

## Libraries that use it

These libraries are built with xmlez: their types come from the published schemas
with `xsd-codegen`, and their parsers from those types with `xml-docs`.

| Library                                                  | What it is for                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [kml-ts](https://jjwtay.github.io/kml-ts/)               | KML 2.2 and 2.3 for Google Earth and other maps, with Google's `gx` extensions, KMZ and GeoJSON |
| [gpx-ts](https://jjwtay.github.io/gpx-ts/)               | GPX 1.0 and 1.1 tracks, routes and waypoints, with GeoJSON                                      |
| [gml-ts](https://jjwtay.github.io/gml-ts/)               | GML 2, 3.1 and 3.2 features of any application schema, with GeoJSON                             |
| [aixm-ts](https://jjwtay.github.io/aixm-ts/)             | Aeronautical data in AIXM 5.1.1 and 5.2, and conversion to GeoJSON                              |
| [wms-ts](https://jjwtay.github.io/wms-ts/)               | WMS 1.0.0 to 1.3.0 capabilities, request URLs and feature info                                  |
| [wmts-ts](https://jjwtay.github.io/wmts-ts/)             | WMTS 1.0.0 capabilities, tile URLs and tile grids                                               |
| [avwx-ts](https://jjwtay.github.io/avwx-ts/)             | Aviation weather, such as METAR and TAF, in AWC XML and IWXXM, with GeoJSON and symbols         |
| [wfs-ts](https://jjwtay.github.io/wfs-ts/)               | WFS capabilities, requests, filters and transactions                                            |
| [cap-alerts-ts](https://jjwtay.github.io/cap-alerts-ts/) | Public alerts in CAP 1.2 and the feeds that list them, with GeoJSON                             |
| [sld-ts](https://jjwtay.github.io/sld-ts/)               | Map styles in SLD 1.0.0 and 1.1.0: parsing, building, evaluation and legends                    |
| [shapefile-ts](https://jjwtay.github.io/shapefile-ts/)   | Shapefiles, with their metadata of ArcGIS, FGDC and ISO 19139 in XML, and GeoJSON               |

They have the same author as xmlez. Each change to the packages of xmlez is
checked against all of them before it is released.

## What it is not

- **Not a validator.** Generated parsers check what the types say: required
  values, numbers, booleans and enumerations. They do not check every XSD
  facet. The XSD's facets become [JSON Schema tags](/guide/json-schema), which
  a JSON Schema validator can check after parsing.
- **Not a document editor.** Comments, processing instructions, the XML
  declaration and CDATA markers are not kept, so reading a document and
  writing it back keeps the data, not the exact text.
- **Not a streaming parser.** Documents are parsed into a tree first, by the
  adapter, then read into your types. A document that is too large for that can
  be [read in parts](/guide/adapters#large-documents).

[Why xmlez](/guide/comparison) compares this with using an XML parser alone,
a validator such as Zod, decorators, and other XSD tools.

## Requirements

- Node.js 20 or later, and 22 or later for `@xmlez/adapter-sax`.
- TypeScript 7.1 or later for the generators: xml-docs, xsd-codegen and
  `generateXsdFromFiles` use the native compiler's `typescript/sync` API.
- Generated parsers depend only on `@xmlez/adapter` and the adapter you pick.

Next, [get started](/guide/getting-started) with your own types, or follow
the [tutorial](/guide/xsd-to-parser) from an XML Schema to a typed parser.

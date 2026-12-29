---
layout: home

hero:
  name: xmlez
  text: Typed XML for TypeScript
  tagline: Parsers and builders generated from your types. TypeScript generated from XML Schema. Schemas written back from TypeScript. All plain, readable code.
  image:
    src: /logo.svg
    alt: xmlez
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: XSD to a typed parser
      link: /guide/xsd-to-parser
    - theme: alt
      text: View on GitHub
      link: https://github.com/jjwtay/xmlez

features:
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#6d5dfc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>'
    title: Your types are the schema
    details: Annotate interfaces, type aliases or classes with a few JSDoc tags. xml-docs reads them with the TypeScript compiler and generates parseX and buildX for every root type.
    link: /packages/xml-docs
    linkText: xml-docs
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#6d5dfc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h10l6 6v10H4z"/><path d="M14 4v6h6"/><path d="M8 14l-2 2 2 2M12 14l2 2-2 2"/></svg>'
    title: XSD in, TypeScript out
    details: Point xsd-codegen at an XML Schema, with its includes and imports, and get interfaces, types or classes that are ready for xml-docs. Substitution groups, xsi:type, mixed content and namespaces included.
    link: /packages/xsd-codegen
    linkText: xsd-codegen
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#6d5dfc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>'
    title: TypeScript in, XSD out
    details: generateXsd writes XML Schema documents for annotated types. Generated with roundTrip, real-world schemas such as KML, GPX and Maven come back with the same components.
    link: /guide/typescript-to-xsd
    linkText: TypeScript to XSD
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#6d5dfc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H6a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h2"/><path d="M16 3h2a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-2"/></svg>'
    title: JSON Schema for free
    details: Generated types carry the tags ts-json-schema-generator reads, so ranges, lengths, patterns, occurrences and defaults from the XSD end up in your JSON Schema too.
    link: /guide/json-schema
    linkText: JSON Schema
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#6d5dfc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/></svg>'
    title: Bring your own XML engine
    details: Generated code works through a tiny XmlAdapter interface. Use fast-xml-parser, the faster sax, or the DOMParser that browsers already have, with no other dependencies.
    link: /guide/adapters
    linkText: Adapters
  - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#6d5dfc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>'
    title: Tested against real schemas
    details: OGC KML 2.2, GPX 1.0 and 1.1, Maven POM, Sitemaps and W3C XML Signature are round-tripped in every declaration style, with strict TypeScript throughout.
    link: /packages/xsd-codegen#tested-with
    linkText: Tested with
---

<div class="home-section">

## Annotate, generate, parse

<p class="lead">Describe the XML with the types you would write anyway. One command turns them into a typed parser and builder.</p>

::: code-group

```ts [book.ts]
/** @xmlRoot book */
export interface Book {
  /** @xmlAttribute */
  id: string;
  /** @xmlAttribute */
  format?: "hardcover" | "paperback";
  title: string;
  /** @xmlElement year */
  published?: number;
  /**
   * @xmlList authors
   * @xmlItem author
   */
  authors: Author[];
}

export interface Author {
  /** @xmlAttribute */
  role?: "writer" | "editor";
  /** @xmlText */
  name: string;
}
```

```sh [terminal]
npx xml-docs src/book.ts --out src/book.xml.ts
```

```ts [main.ts]
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

import { buildBook, parseBook } from "./book.xml.js";

const book = parseBook(
  `<book id="b1" format="paperback">
     <title>Dune</title>
     <year>1965</year>
     <authors><author role="writer">Frank Herbert</author></authors>
   </book>`,
  fastXmlParserAdapter,
);
// { id: "b1", format: "paperback", title: "Dune", published: 1965,
//   authors: [{ role: "writer", name: "Frank Herbert" }] }

buildBook(book, fastXmlParserAdapter); // the XML again
```

:::

Invalid documents fail with the path to the problem:

```ts
parseBook(`<book id="b1"><title>Dune</title><year>soon</year><authors/></book>`, adapter);
// Error: /book/year: expected a number, got "soon"
```

## One model, every direction

<p class="lead">Start from whichever you have: an XML Schema or TypeScript types. The packages connect them.</p>

<div class="pipeline">
  <div class="step"><strong>XML Schema</strong><span>.xsd files, with includes and imports</span></div>
  <div class="arrow">⇄</div>
  <div class="step accent"><strong>TypeScript types</strong><span>annotated with @xml* tags</span></div>
  <div class="arrow">→</div>
  <div class="step"><strong>Parser and builder</strong><span>parseX / buildX over any adapter</span></div>
  <div class="arrow">+</div>
  <div class="step"><strong>JSON Schema</strong><span>via ts-json-schema-generator</span></div>
</div>

| Package                                                               | What it does                                                                              |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [`@xmlez/xml-docs`](/packages/xml-docs)                               | Generate typed XML parsers and builders from JSDoc-annotated TypeScript types             |
| [`@xmlez/xsd-codegen`](/packages/xsd-codegen)                         | Generate TypeScript interfaces, types or classes, annotated for xml-docs, from XML Schema |
| [`@xmlez/xsd`](/packages/xsd)                                         | XML Schema 1.0 and 1.1 as typed objects; load schema sets; write schemas from TypeScript  |
| [`@xmlez/dtd`](/packages/dtd)                                         | Convert a DTD to XML Schema, for formats that have no schema of their own                 |
| [`@xmlez/adapter`](/packages/adapter)                                 | The `XmlAdapter` interface and the plain-object XML tree every package shares             |
| [`@xmlez/adapter-fast-xml-parser`](/packages/adapter-fast-xml-parser) | An adapter backed by fast-xml-parser, for Node.js                                         |
| [`@xmlez/adapter-domparser`](/packages/adapter-domparser)             | An adapter backed by the DOM's `DOMParser`, with no other dependencies                    |
| [`@xmlez/adapter-sax`](/packages/adapter-sax)                         | An adapter backed by sax: the fastest, for Node.js 22 and browsers                        |

## Built with xmlez

<p class="lead">Libraries for published formats, generated from their schemas.</p>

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

</div>

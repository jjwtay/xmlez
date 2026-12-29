<h1 align="center">
  <!-- One image with its own background: a <picture> follows the color scheme of the system, which can differ from the theme of GitHub. -->
  <img src="docs/public/logo-banner.svg" alt="xmlez" height="120">
</h1>

TypeScript monorepo (npm workspaces) of XML tooling.

**Documentation: [jjwtay.github.io/xmlez](https://jjwtay.github.io/xmlez/)** (guides, package pages and the API reference, built from `docs/`).

| Package                                                              | What it is                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [`@xmlez/xml-docs`](packages/xml-docs)                               | Generate typed XML parsers and builders from JSDoc-annotated TypeScript types                                                   |
| [`@xmlez/xsd`](packages/xsd)                                         | XML Schema 1.0 and 1.1 documents as typed objects, and schemas written from annotated TypeScript (`@xsd*` and JSON Schema tags) |
| [`@xmlez/xsd-codegen`](packages/xsd-codegen)                         | Generate TypeScript interfaces, types or classes, annotated for xml-docs and JSON Schema, from XML Schema                       |
| [`@xmlez/dtd`](packages/dtd)                                         | Convert a DTD to XML Schema, for formats that have no schema of their own                                                       |
| [`@xmlez/adapter`](packages/adapter)                                 | The `XmlAdapter` interface and XML tree shared by all packages                                                                  |
| [`@xmlez/adapter-fast-xml-parser`](packages/adapter-fast-xml-parser) | Adapter backed by fast-xml-parser                                                                                               |
| [`@xmlez/adapter-domparser`](packages/adapter-domparser)             | Adapter backed by `DOMParser`                                                                                                   |
| [`@xmlez/adapter-sax`](packages/adapter-sax)                         | Adapter backed by `sax`: the fastest, for Node.js 22 and browsers                                                               |

Annotated TypeScript types are the single description of a document: parsers,
builders, XML Schema and JSON Schema all come from them. See
[Why xmlez](docs/guide/comparison.md) for how that compares with using an XML
parser alone, a validator such as Zod, decorators, or other XSD tools.

## Used by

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

## Versions

All `@xmlez/*` packages have the same version. A breaking change waits for the next major version, also before 1.0: `0.21.0` does not break what works with `0.20.0`, and the first release that may is `1.0.0`.

These changes are breaking:

- An export, an option, a value of an option or a flag of a command is removed or renamed, or a default changes.
- An exported type changes so that code stops compiling, such as a new required member of `XmlAdapter`, which also breaks adapters written by others. So does a new or stricter conformance case that such an adapter fails.
- A parser or builder that an earlier version generated no longer compiles or runs with the new `@xmlez/adapter`.
- A document gives other values, errors or reports, is accepted or rejected differently, or is written as other XML.
- For the same input and options, the generators write types that existing code no longer compiles with, or code that behaves differently. Additions, such as another exported type, are not breaking.
- A higher minimum version of Node.js or TypeScript, a browser that is no longer supported, or a new required peer dependency.

These are not:

- A bug fix: a change towards XML, XML Schema or the documented behavior, also when it changes types, values, errors or written XML. It is no reason to stop a parser or builder that an earlier version generated from compiling or running: that stays breaking.
- A new export or option, and a new value of a union, such as another value of `errors` or another reason of a report. A `switch` over all values, or code that passes the value on to a narrower type, may have to allow for it.
- Newly generated code that needs a newer `@xmlez/adapter`, and a new runtime dependency of a package.

The changelog says so when a fix or a new value can affect existing code.

## Getting started

```sh
npm install
npm test          # vitest (runtime + type tests)
npm run typecheck # tsc --noEmit per package
npm run build     # tsc -> packages/*/dist
npx oxlint        # lint
npx oxfmt         # format
npm run docs:dev  # preview the documentation site
npm run docs:build # rebuild it: API reference from doc comments, then VitePress
npm run check     # full Definition-of-Done gate
npm run changeset # describe a change for the next release
```

CI (`.github/workflows/ci.yml`) runs `npm run check` on every pull request and
push to `main`. Releases are versioned with
[changesets](https://github.com/changesets/changesets); see
[Contributing](docs/guide/contributing.md#releasing).

See [AGENTS.md](./AGENTS.md) for conventions and the TDD workflow.

## License

[MIT](./LICENSE)

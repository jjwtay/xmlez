# xmlez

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

They have the same author as xmlez. Each change to the packages of xmlez is
checked against all of them before it is released.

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

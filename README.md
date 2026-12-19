# xmlez

TypeScript monorepo (npm workspaces) of XML tooling.

**Documentation: [jjwtay.github.io/xmlez](https://jjwtay.github.io/xmlez/)** (guides, package pages and the API reference, built from `docs/`).

| Package                                                              | What it is                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [`@xmlez/xml-docs`](packages/xml-docs)                               | Generate typed XML parsers and builders from JSDoc-annotated TypeScript types                                                   |
| [`@xmlez/xsd`](packages/xsd)                                         | XML Schema 1.0 and 1.1 documents as typed objects, and schemas written from annotated TypeScript (`@xsd*` and JSON Schema tags) |
| [`@xmlez/xsd-codegen`](packages/xsd-codegen)                         | Generate TypeScript interfaces, types or classes, annotated for xml-docs and JSON Schema, from XML Schema                       |
| [`@xmlez/adapter`](packages/adapter)                                 | The `XmlAdapter` interface and XML tree shared by all packages                                                                  |
| [`@xmlez/adapter-fast-xml-parser`](packages/adapter-fast-xml-parser) | Adapter backed by fast-xml-parser                                                                                               |
| [`@xmlez/adapter-domparser`](packages/adapter-domparser)             | Adapter backed by `DOMParser`                                                                                                   |
| [`xmlez`](packages/xmlez)                                            | Core library (placeholder)                                                                                                      |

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
```

See [AGENTS.md](./AGENTS.md) for conventions and the TDD workflow.

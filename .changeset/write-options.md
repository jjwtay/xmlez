---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated build functions take write options, with which a caller chooses the prefix of a namespace, or none.

- `@xmlez/adapter`: the new type `XmlWriteOptions`, with `prefixes`: the prefix to write for a namespace, by its URI. `""` makes it the default namespace, so `buildBook(book, adapter, { prefixes: { "urn:example:books": "" } })` writes `<book xmlns="urn:example:books" …>` and not `<b:book …>`.
- `@xmlez/xml-docs`: every generated build function has the optional third argument. Without it, documents are written as before. Generated modules import `XmlWriteOptions`, so they need this version of the adapter package, and a module given with `--adapter-module` has to export it. Regenerate parsers to get the option.
- `@xmlez/xsd`: `buildSchema` has it too.

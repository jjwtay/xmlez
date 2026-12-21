---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parsers can read one namespace as another, with the `namespaceAliases` read option.

- `@xmlez/adapter`: `XmlReadOptions` gains `namespaceAliases`, an object whose keys are namespaces read as the namespace that is their value.
- `@xmlez/xml-docs`: `parseKml(xml, adapter, { namespaceAliases: { "http://earth.google.com/kml/2.1": "http://www.opengis.net/kml/2.2" } })` reads a document in the older namespace, which used to fail with `expected root`. An alias covers element names, prefixed attribute names and the type named by `xsi:type`. The key `""` stands for names in no namespace, so a document with no namespace declaration can be read; it does not cover attributes without a prefix. A value of `""` is not allowed, and the parse function throws a `TypeError` before it reads the document. Aliases are not chained. Raw `@xmlAny` content and `@xmlAnyAttribute` entries are kept as written, with the namespaces the document declared, and build functions write the namespaces of the types as before. Regenerate parsers to get the option.
- `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same option.

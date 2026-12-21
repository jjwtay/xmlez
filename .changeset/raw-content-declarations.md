---
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Raw `@xmlAny` content is written with the namespace declarations it needs.

- `@xmlez/xml-docs`: when the parser keeps an element in an `@xmlAny` property, it copies onto it the declarations in scope for the prefixes of its names (the element's, its attributes' and its descendants'), and the default namespace for names without a prefix. Such content used to be built with no declaration unless an `@xmlAnyAttribute` property happened to carry one along, so the XML was not namespace-well-formed: with types from the KML 2.2 schema, `<my:foo>` inside `<ExtendedData>` lost `xmlns:my`. Parsed values change: an element in an `@xmlAny` property gains `xmlns` or `xmlns:*` attributes when the declaration was made on an ancestor. Prefixes that appear only in values, such as `xsi:type="my:Foo"`, are not covered. Regenerate parsers to get the fix.
- `@xmlez/xsd`: the schema parser is regenerated, so the raw content of `<xs:documentation>` and `<xs:appinfo>` carries its declarations in the same way.

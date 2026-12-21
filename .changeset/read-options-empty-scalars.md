---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parsers can read an empty number, boolean or enumeration as absent, with the `emptyScalars` read option.

- `@xmlez/adapter`: `XmlReadOptions` gains `emptyScalars`, `"error"` (the default) or `"absent"`.
- `@xmlez/xml-docs`: with `parseKml(xml, adapter, { emptyScalars: "absent" })`, an element, attribute or `@xmlText` value of a number, boolean or enumeration type that has no text, or only spaces, tabs and line breaks, is read as if it were not there. `<drawOrder/>` used to throw `expected a number, got ""`. An optional one is left out of the result, a required one is a `missing required value` error, and in a repeated element or an `@xmlList` the empty occurrences are left out. Strings, list values and enumerations that have an empty value are not affected, and `xsi:nil="true"` is still read as `null`. Without the option nothing changes. Regenerate parsers to get the option.
- `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same option.

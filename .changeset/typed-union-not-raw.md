---
"@xmlez/xml-docs": patch
---

An element read through an `xsi:type` union is no longer also kept in the type's `@xmlAny` property.

A type with both a property that is a union chosen by `xsi:type` and an `@xmlAny` property read the union's element twice: as the typed value, and once more as raw content. A build then wrote the element twice, so a document that was read and built again gained a copy of it. Parsed values change: the `@xmlAny` property no longer holds those elements. Regenerate parsers to get the fix.

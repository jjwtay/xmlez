---
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

Namespace declarations kept by an `@xmlAnyAttribute` property no longer break the document that is built.

- `@xmlez/xml-docs`: a document that used one of the builder's prefixes for another namespace was written with elements in the wrong namespace, and could lose content when it was read again. A document in an old namespace, read with `namespaceAliases`, was written in the old one. The kept declaration is now replaced when no kept attribute uses it; otherwise the builder's names take another prefix there. An element in no namespace is written with `xmlns=""` where a kept default declaration would apply to it. A kept attribute whose prefix is declared on an element that does not keep attributes now gets that declaration in its property (`"xmlns:o": "urn:o"` beside `"o:k": "1"`); it was written without one, which namespace-aware parsers reject. Regenerate parsers to get the fix. Generated modules without `@xmlAnyAttribute` do not change.
- `@xmlez/xsd`: the schema parser is regenerated, so it has the same fix.

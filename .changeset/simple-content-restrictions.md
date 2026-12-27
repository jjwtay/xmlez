---
"@xmlez/xsd-codegen": minor
"@xmlez/xsd": minor
---

With `roundTrip`, a `restriction` in `simpleContent` is written back as a restriction, with its facets, its enumeration and its inline simple type, and so is an attribute with `use="prohibited"`, in simple and in complex content. Before, `generateXsd` wrote an extension without them, which accepted other documents, and did not compile when the restriction declared an attribute again. The types have the new tag `@xsdProhibited` for this, and `@xsdFacets` and `simpleType=` on a type. Without `roundTrip` they are the same as before.

`generateXsd` reports these tags when they are on a type that it does not write as such a restriction.

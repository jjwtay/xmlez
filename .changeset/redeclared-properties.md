---
"@xmlez/xml-docs": patch
---

A property that several types of an intersection declare is read and written as its last declaration says, as when an interface redeclares it.

The tags of all declarations were collected, so `B & { … }` was rejected with `Only one of … may be used` when both had an `@xmlAny`, `@xmlAnyAttribute` or `@xmlAttribute` property of the same name. The types that `@xmlez/xsd-codegen` writes with `style: "type"` have those when a base type and its extension both have an `xs:any` or `xs:anyAttribute`. An element was read in the namespace of the first declaration, so its content could be lost without an error.

A hand-written intersection that declares an element twice can now write it in another place or namespace: those of the last declaration.

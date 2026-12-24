---
"@xmlez/xml-docs": minor
"@xmlez/xsd": patch
---

Generated parsers are faster and smaller. Generate the parsers again to get this. What they read and write, the errors and the reports stay the same, and so do the types.

- Each reader goes through the children of an element once, and not once for each property.
- Each full name (`{urn:x}name`) is written once in a module, as a constant.
- One helper leaves out the members that are absent.

The parser of `@xmlez/xsd` is generated again with this.

---
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parsers and builders use the forms of numbers of XML Schema instead of those of JavaScript.

- `INF`, `-INF` and `NaN` are read as numbers. They were errors, and still are for a property with `@xmlInteger`. **A `number` that comes from a document can now be `Infinity` or `NaN`.**
- `Infinity`, `0x10`, `0b1` and `0o7` are errors. They were read as numbers, and are not valid in any numeric type.
- Infinite numbers are written as `INF` and `-INF`, not as `Infinity`.
- Small and large numbers are written without an exponent: `0.0000001`, not `1e-7`, which is not a valid `xs:decimal`. Numbers with an exponent are still read.

Generate parsers again to get this.

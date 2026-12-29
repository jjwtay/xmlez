---
"@xmlez/xsd-codegen": patch
---

Give a warning when an element between two places of an `xs:any` is written after the second one, such as when a base type and its extension both have an `xs:any` and the same element. The order was lost without a warning. The generated code is the same, but `--strict` now fails for such a schema.

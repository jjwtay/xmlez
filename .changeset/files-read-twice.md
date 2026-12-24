---
"@xmlez/xsd": patch
"@xmlez/xsd-codegen": patch
---

A schema document that is both imported and included no longer gives a false `Duplicate …` warning for each of its components. When such a document is redefined with `xs:redefine` or `xs:override`, the result no longer depends on the order of the imports. Real duplicates still give a warning.

---
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

Names that every JavaScript object has, such as `toString` and `constructor`, are no longer mistaken for values:

- An `xsi:type` with such a name is an `unknown xsi:type` error. `xsi:type="constructor"` was read as raw XML nodes, without an error, and others threw a `TypeError`.
- An attribute with such a name that is absent is read as absent, and not as a function.
- A builder no longer writes the text of a function for an optional property with such a name that is absent. The getters of classes are still written.
- A prefix with such a name that is not declared is treated as not declared.

Generate parsers again to get this.

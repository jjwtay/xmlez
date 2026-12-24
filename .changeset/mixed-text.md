---
"@xmlez/xsd-codegen": minor
---

The text of mixed types has one property, with a name of its own. Schemas such as XHTML 1.0 Strict got types that xml-docs rejects:

- A mixed type that extends a mixed type and adds only attributes no longer gets a second text property.
- Text beside an attribute named `value` is `valueText`. The attribute keeps `value`.

A mixed type with a content model without elements, such as an empty `xs:sequence`, now has its text in `value`, or in `valueText` when a type that extends it has a property named `value` (`valueText2` when one has a `valueText` too). The text was lost.

**Code can stop compiling**, since two kinds of types lose `value`. The text was taken out of its place there, and `x<y/>z` was written back as `xz<y/>`. It is now in `content`, in its place:

- a mixed type that extends a mixed type with an `xs:any`, and adds only attributes;
- an abstract mixed type without a content model that other types extend with an `xs:any`, such as `AbstractMetaDataType` of GML 3.1.1.

Whether a type has a text property, and its name, can depend on the types that extend it: adding a schema to a set can remove `value` from a type, or rename it to `valueText` or `valueText2`.

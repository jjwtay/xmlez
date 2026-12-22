---
"@xmlez/xsd-codegen": patch
---

Elements of an `xs:any` are written where the schema has them, and not after all other elements.

The `@xmlAny` property was declared last whatever the schema said, so a document with other namespaces' elements before a type's own ones, such as a GPX 1.0 `<rte>` or `<trk>`, was written back in an order the schema does not allow. The property is now where the type's last wildcard is. Names, types and parsed values do not change; generate the types and the parsers again to get the new order.

There is a new warning when an element that can follow a wildcard is still written before it, as with two wildcards that have an element between them. With `--strict`, generation fails for such a schema. The elements of an `xs:all` give no warning.

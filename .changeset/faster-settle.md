---
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

Building is faster for modules with an `@xmlAny` or `@xmlAnyAttribute` property or a type chosen by `xsi:type`, and with the `prefixes` option.

Since 0.7.0, the build functions of such modules searched every element for namespace declarations. They no longer do that for elements without attributes, which have none. The documents that they write are the same. Generate the modules again to get this. `buildSchema` of `@xmlez/xsd` has it too.

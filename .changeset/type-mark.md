---
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

An attribute value that starts with `{type}` is written like any other.

Since 0.7.0, the build functions of modules with an `@xmlAny` or `@xmlAnyAttribute` property or a type chosen by `xsi:type`, and all of them with the `prefixes` option, took such a value for the name of a type. The `{type}` was left out of an attribute that the types declare, and the element could get another prefix or an `xmlns=""`, also for an attribute that is kept by `@xmlAnyAttribute`. Generate the modules again to get the fix. `buildSchema` of `@xmlez/xsd` has it too.

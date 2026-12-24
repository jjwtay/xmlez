---
"@xmlez/xml-docs": patch
---

A type with `@xmlNil` and `@xmlAnyAttribute` no longer keeps `xsi:nil` among the other attributes too. When a document had another prefix than `xsi` for it, `xsi:nil` was written twice, which is not well-formed.

`<e i:nil="true"/>` is now read as `{ nil: true }`, without `"i:nil"` in the property for the other attributes. The other attributes stay, also `xsi:type`, and so does a namespace declaration on the element itself. A nil type that has `@xmlRoot` and is read from an element with `xsi:nil="false"` is written with `xsi:nil="true"`, as its type says. Before, that value was kept with the prefix `xsi`.

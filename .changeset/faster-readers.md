---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parsers take about 30 to 55% less time. Generate yours again to get this. They need this version of `@xmlez/adapter` to compile.

- The read option `errors` takes `"ignore"`: it reads the same as `"report"`, without making reports and without `onReport`. Code that passes `XmlReadOptions["errors"]` on to something that takes only `"throw" | "report"` has to allow for it.
- `getAttributes` keeps an attribute named `__proto__`, which was lost without a report. Parsers now read it, keep it with `@xmlAnyAttribute` or report it, also those that were generated before, and new builders write it back. With `@xmlez/adapter-fast-xml-parser` it is still dropped.
- Read options that are inherited from another object now also count inside of elements that can be left out with `errors: "report"`.

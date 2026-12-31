---
"@xmlez/adapter": patch
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

With `errors: "report"` and `unknownMembers: "leaveOut"` together, report an unknown member of a property with `@xmlOpenGroup` as `unknownElement`, with its own path, as with `"leaveOut"` alone. The element around it was reported as `invalid`, so a valid extension looked like an error, and other errors in that element had no report. Generate your parsers again to get this. What is read stays the same, but the reasons and paths of these reports change. Where a document has more elements than allowed, one with only an unknown member has no `invalid` any more, and when it comes before the one that is read, neither has a `tooMany`.

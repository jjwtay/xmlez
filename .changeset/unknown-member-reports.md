---
"@xmlez/adapter": patch
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

With `errors: "report"` and `unknownMembers: "leaveOut"` together, report an unknown member of a property with `@xmlOpenGroup` as `unknownElement`, with its own path, as with `"leaveOut"` alone. The element around it was reported as `invalid`, so a valid extension looked like an error, and other errors in that element had no report. Generate your parsers again to get this. What is read stays the same, but the reasons and paths of these reports change. A document with more elements than allowed has no `invalid` or `tooMany` for one that has only an unknown member.

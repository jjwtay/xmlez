---
"@xmlez/xml-docs": minor
"@xmlez/xsd-codegen": minor
---

`onReport` is told of the `xsi:type` of an element with `xsi:nil="true"` when it
is lost, with the reason `unknownAttribute`. It was left out without a report,
although the element that is written back can be invalid without it. Parsers for
types with nil elements have to be generated again, and can then give new reports
for the same documents. What is read and written stays the same.

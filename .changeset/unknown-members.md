---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd-codegen": minor
---

A parser can leave out an extension that its types do not know. With the new
option `openGroups` (`--open-groups`), `xsd-codegen` writes the new tag
`@xmlOpenGroup` on required references to abstract elements. For those, the new
read option `unknownMembers: "leaveOut"` leaves out the element around a member
of a foreign namespace and tells `onReport` of the member, where the parser would
reject the document. What is left out is lost when the document is written again.
Without the option, and for types without the tag, nothing changes.

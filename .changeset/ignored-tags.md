---
"@xmlez/xml-docs": minor
---

An `@xml*` tag in a comment that starts after other code on its line, as in `{ /** @xmlAttribute */ id: string }`, is now an error: `@xmlAttribute is ignored: start its comment on a new line`. TypeScript does not give such a comment to the property or type, so the tag had no effect, and nothing said so. This also replaces the errors that hid the cause, such as `No @xmlRoot types found`.

**Types that have such a tag do not generate until its comment is on a new line.** Types from xsd-codegen are not affected.

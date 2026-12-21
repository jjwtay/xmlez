---
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

Generated parsers read a boolean that has white space around it.

- `@xmlez/xml-docs`: a boolean element, attribute or text with spaces, tabs or line breaks around the value is read, as `xs:boolean` allows: `<visibility> 1 </visibility>`, or `true` on a line of its own, used to throw `expected a boolean`. Only the white space XML Schema collapses is ignored (space, tab, line feed and carriage return), so a no-break space around the value is still an error. Numbers and the `xsi:nil` and `xsi:type` values are read as before. Regenerate parsers to get the fix.
- `@xmlez/xsd`: the schema parser is regenerated, so boolean attributes such as `mixed=" true "` are read in the same way.

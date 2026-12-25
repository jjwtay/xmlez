---
"@xmlez/adapter-fast-xml-parser": patch
---

Read documents whose DOCTYPE has common declarations of attributes: an `<!ATTLIST>` with several attributes, with a list of values such as `(x|y)`, with white space before the `>`, or without attributes. They were errors. Default values of attributes are still not applied.

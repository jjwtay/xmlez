---
"@xmlez/adapter-fast-xml-parser": patch
---

Read more well-formed documents, and read some of them right:

- A document can start with `<?xml-stylesheet …?>` or `<?xml-model …?>`, and a processing instruction can have a tab or line break after its name. Both were errors.
- Quotes in processing instructions, as in `<?p it's?>`, no longer lose what is between two of them.
- A DOCTYPE in CDATA or in an attribute value is read as written. Its parameter entities were replaced by spaces.
- A DOCTYPE with a parameter entity or `#FIXED` can have `]>` in comments and values, and `%p;` in comments.
- A `>` in the default value of an attribute no longer gives another root element.
- Documents with many `<!DOCTYPE` or `<!ENTITY %` no longer take seconds.

Some documents with a malformed DOCTYPE, or with a reference such as `%p;` after a `]>` in a value, are errors now.

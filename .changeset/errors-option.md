---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parsers can read documents that have errors. One bad value rejected the whole document. With the new read option `errors: "report"`, what cannot be read is left out and reported to `onReport`:

```ts
parseKml(xml, adapter, {
  errors: "report",
  onReport: ({ path, message }) => console.warn(`${path}: ${message}`),
});
```

- Where one element is expected and there are more, the first that can be read is kept.
- A required attribute or element that is missing or cannot be read gets the value of its `@default` tag. Without one, the object that needs it is left out, and at the root the document is rejected.
- What is returned always matches the types. An optional value never gets its default.

Reports have three new reasons, `invalid`, `tooMany` and `defaultUsed`, and an `error`.

Generate parsers again to use it.

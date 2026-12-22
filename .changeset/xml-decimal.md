---
"@xmlez/adapter": patch
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

A `string` with the new tag `@xmlDecimal` is a decimal that keeps its digits:

```ts
/** @xmlDecimal */
amount: string; // "1.50"
```

The parser rejects a text that is not a decimal, such as `1e3` or `abc`. `generateXsd` writes `xs:decimal`.

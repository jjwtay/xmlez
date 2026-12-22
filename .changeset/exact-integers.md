---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
"@xmlez/xsd-codegen": minor
---

Large integers no longer change silently when they are read. A `number` cannot hold every integer beyond 9007199254740991, so `9007199254740993` became `9007199254740992`.

**xml-docs:** a property can have the type `bigint`, which keeps every digit, also in arrays and with string literals (`bigint | "all"`). The new tag `@xmlInteger` on a `number` makes an integer that `number` would change an error, such as `/order/id: 9007199254740993 cannot be read exactly as a number`. Integers of such a property are written with all their digits, not with an exponent. A `number` without the tag is read and written as before.

**adapter:** the new read option `inexactIntegers: "round"` reads the nearest number instead of the error.

**xsd-codegen:** every property with an integer type gets `@xmlInteger`. The TypeScript types do not change. **With a parser generated again, a document with an integer that `number` would change is now an error**; use the read option to read it as before. The generated parser then uses `BigInt`, which needs ES2020.

**xsd:** `generateXsd` writes `xs:integer` for a `bigint`, and for a `number` with `@xmlInteger`; JSON Schema tags such as `@minimum` still choose a narrower type.

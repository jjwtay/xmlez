---
"@xmlez/xsd-codegen": minor
"@xmlez/xsd": minor
---

`@xmlez/xsd-codegen` has the option `numbers: "exact"` (`--numbers exact`), which keeps every digit of a number: `long`, `integer` and the like become `bigint`, unless their facets leave only integers that `number` has, and `decimal` becomes a `string` with `@xmlDecimal`. The default, `"native"`, writes the same as before.

`generateXsd` in `@xmlez/xsd` keeps the digits of an integer in `@default` and `@const` that `number` cannot hold. It was rounded before.

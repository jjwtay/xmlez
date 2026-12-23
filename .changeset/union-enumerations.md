---
"@xmlez/xsd-codegen": minor
---

An enumeration that restricts a union of numbers and strings keeps the strings it lists. It became `number`, and the parser rejected its strings:

```ts
export type SmallSize = number | "x"; // was: number
```

It is only strings, such as `"x"`, when no number is listed.

**A value can change from a number to a string**, which a type-check does not always show: when the union itself has a string such as `"1"`, and the enumeration lists it, the type is `number | "1"`, and the value `1` of a document is read as `"1"`. Code such as `size === 1` still compiles then, and is no longer true. Values of the union itself are read like this already.

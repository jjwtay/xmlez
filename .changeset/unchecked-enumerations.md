---
"@xmlez/xsd-codegen": minor
---

An enumeration that restricts a union such as `xs:integer xs:string` no longer rejects valid values. With `1` and `x` listed, `01` is valid too, since it is the same number, but the parser rejected it. The type is now `string` when a listed value is read as a number or a boolean:

```ts
export type S = string; // was: "1" | "x"
```

**Code can stop compiling**, such as a `switch` over the values of such a type. The values are no longer checked, which a new warning says:

```text
simpleType "S": its values are not checked, since "1" can be written in other ways
```

The type stays a union of strings when no number or boolean is listed, and when a member such as `xs:string` comes first. With `roundTrip`, `generateXsd` writes a type that became `string` without its enumeration.

---
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
"@xmlez/xsd-codegen": minor
---

Support nil elements (`xsi:nil`).

- `@xmlez/xml-docs`: an element whose type allows `null` (`note: string | null`, or `(string | null)[]` for a repeated element) reads `xsi:nil="true"` as `null` and writes `null` as an empty element with `xsi:nil="true"`. `null` on an attribute, text, `@xmlList` or `@xmlKind` union is now reported; it used to be dropped from the type silently. The model's `ElementField` and `TypedField` have a `nillable` property.
- `@xmlez/xsd-codegen`: `nillable="true"` elements become `T | null`.
- `@xmlez/xsd`: schemas written from TypeScript get `nillable="true"` for elements whose type allows `null`.
- `@xmlez/xml-docs`: fixes an unused `value` parameter in the writer of a type whose only property is a required `@xmlType`.

# @xmlez/xsd

## 0.4.0

### Minor Changes

- fe79baa: Raw `@xmlAny` content is written with the namespace declarations it needs.

  - `@xmlez/xml-docs`: when the parser keeps an element in an `@xmlAny` property, it copies onto it the declarations in scope for the prefixes of its names (the element's, its attributes' and its descendants'), and the default namespace for names without a prefix. Such content used to be built with no declaration unless an `@xmlAnyAttribute` property happened to carry one along, so the XML was not namespace-well-formed: with types from the KML 2.2 schema, `<my:foo>` inside `<ExtendedData>` lost `xmlns:my`. Parsed values change: an element in an `@xmlAny` property gains `xmlns` or `xmlns:*` attributes when the declaration was made on an ancestor. Prefixes that appear only in values, such as `xsi:type="my:Foo"`, are not covered. Regenerate parsers to get the fix.
  - `@xmlez/xsd`: the schema parser is regenerated, so the raw content of `<xs:documentation>` and `<xs:appinfo>` carries its declarations in the same way.

### Patch Changes

- Updated dependencies [fe79baa]
  - @xmlez/xml-docs@0.4.0
  - @xmlez/adapter@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [c0906b6]
  - @xmlez/xml-docs@0.3.0
  - @xmlez/adapter@0.3.0

## 0.2.0

### Minor Changes

- 1a26a12: Support nil elements (`xsi:nil`).

  - `@xmlez/xml-docs`: an element whose type allows `null` (`note: string | null`, or `(string | null)[]` for a repeated element) reads `xsi:nil="true"` as `null` and writes `null` as an empty element with `xsi:nil="true"`. `null` on an attribute, text, `@xmlList` or `@xmlKind` union is now reported; it used to be dropped from the type silently. The model's `ElementField` and `TypedField` have a `nillable` property.
  - `@xmlez/xsd-codegen`: `nillable="true"` elements become `T | null`.
  - `@xmlez/xsd`: schemas written from TypeScript get `nillable="true"` for elements whose type allows `null`.
  - `@xmlez/xml-docs`: fixes an unused `value` parameter in the writer of a type whose only property is a required `@xmlType`.

### Patch Changes

- Updated dependencies [1a26a12]
  - @xmlez/xml-docs@0.2.0
  - @xmlez/adapter@0.2.0

## 0.1.0

### Minor Changes

- 98ed4bd: First release.

### Patch Changes

- Updated dependencies [98ed4bd]
  - @xmlez/adapter@0.1.0
  - @xmlez/xml-docs@0.1.0

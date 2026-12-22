# @xmlez/xsd-codegen

## 0.7.2

### Patch Changes

- Updated dependencies [c7bc28d]
- Updated dependencies [1ea1c89]
  - @xmlez/xsd@0.7.2
  - @xmlez/adapter@0.7.2
  - @xmlez/adapter-fast-xml-parser@0.7.2

## 0.7.1

### Patch Changes

- @xmlez/xsd@0.7.1
  - @xmlez/adapter@0.7.1
  - @xmlez/adapter-fast-xml-parser@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies [5262644]
  - @xmlez/adapter@0.7.0
  - @xmlez/xsd@0.7.0
  - @xmlez/adapter-fast-xml-parser@0.7.0

## 0.6.1

### Patch Changes

- bf51c91: Elements of an `xs:any` are written where the schema has them, and not after all other elements.

  The `@xmlAny` property was declared last whatever the schema said, so a document with other namespaces' elements before a type's own ones, such as a GPX 1.0 `<rte>` or `<trk>`, was written back in an order the schema does not allow. The property is now where the type's last wildcard is. Names, types and parsed values do not change; generate the types and the parsers again to get the new order.

  There is a new warning when an element that can follow a wildcard is still written before it, as with two wildcards that have an element between them. With `--strict`, generation fails for such a schema. The elements of an `xs:all` give no warning.

- Updated dependencies [33e3d77]
  - @xmlez/xsd@0.6.1
  - @xmlez/adapter@0.6.1
  - @xmlez/adapter-fast-xml-parser@0.6.1

## 0.6.0

### Patch Changes

- Updated dependencies [fb8a6d1]
- Updated dependencies [b251433]
  - @xmlez/xsd@0.6.0
  - @xmlez/adapter@0.6.0
  - @xmlez/adapter-fast-xml-parser@0.6.0

## 0.5.1

### Patch Changes

- Updated dependencies [d12fede]
  - @xmlez/adapter@0.5.1
  - @xmlez/adapter-fast-xml-parser@0.5.1
  - @xmlez/xsd@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [3151953]
- Updated dependencies [af6e3cb]
- Updated dependencies [b6b11e2]
- Updated dependencies [ab3b7e6]
  - @xmlez/xsd@0.5.0
  - @xmlez/adapter@0.5.0
  - @xmlez/adapter-fast-xml-parser@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [fe79baa]
  - @xmlez/xsd@0.4.0
  - @xmlez/adapter@0.4.0
  - @xmlez/adapter-fast-xml-parser@0.4.0

## 0.3.0

### Minor Changes

- c0906b6: Tell same-named elements of different namespaces apart in unions.

  - `@xmlez/xml-docs`: `@xmlKind` takes an optional element name (`/** @xmlKind altitudeMode */ kind: "gx:altitudeMode"`), so the kind no longer has to be the element's name; without one, the literal names the element as before. Two members of a union with the same kind are now reported even when their namespaces differ: the generated builder had duplicate `case` labels, did not type-check, and wrote the second element under the first one's name. Members with the same element name in the same namespace are reported as sharing the element name. The model's `ChoiceMember` has a `kind` property and `KindField` an `xmlName` property.
  - `@xmlez/xsd-codegen`: the `kindPrefixes` option (`--kind-prefix <namespace>=<prefix>`) prefixes the kinds of a namespace's elements, as in `"gx:Tour"`, and `kindNames` (`--kind-name <element>=<kind>`) sets the kind of single elements. Without them the output is unchanged, and two elements of a union that share a kind are reported as a warning, so `--strict` fails instead of writing types that xml-docs rejects.

### Patch Changes

- @xmlez/xsd@0.3.0
  - @xmlez/adapter@0.3.0
  - @xmlez/adapter-fast-xml-parser@0.3.0

## 0.2.0

### Minor Changes

- 1a26a12: Support nil elements (`xsi:nil`).

  - `@xmlez/xml-docs`: an element whose type allows `null` (`note: string | null`, or `(string | null)[]` for a repeated element) reads `xsi:nil="true"` as `null` and writes `null` as an empty element with `xsi:nil="true"`. `null` on an attribute, text, `@xmlList` or `@xmlKind` union is now reported; it used to be dropped from the type silently. The model's `ElementField` and `TypedField` have a `nillable` property.
  - `@xmlez/xsd-codegen`: `nillable="true"` elements become `T | null`.
  - `@xmlez/xsd`: schemas written from TypeScript get `nillable="true"` for elements whose type allows `null`.
  - `@xmlez/xml-docs`: fixes an unused `value` parameter in the writer of a type whose only property is a required `@xmlType`.

### Patch Changes

- Updated dependencies [1a26a12]
  - @xmlez/xsd@0.2.0
  - @xmlez/adapter@0.2.0
  - @xmlez/adapter-fast-xml-parser@0.2.0

## 0.1.0

### Minor Changes

- 98ed4bd: First release.

### Patch Changes

- Updated dependencies [98ed4bd]
  - @xmlez/adapter@0.1.0
  - @xmlez/adapter-fast-xml-parser@0.1.0
  - @xmlez/xsd@0.1.0

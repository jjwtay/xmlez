# @xmlez/xsd-codegen

## 0.22.0

### Minor Changes

- f272ae9: Add the tag `@xmlDefault` to `xml-docs`, and the option `xmlDefaults` (`--xml-default "<type>/<element>=<JSON>"`) to `xsd-codegen`, which writes it. The tag says what a parser fills in for a required attribute or element that is missing or cannot be read, with `errors: "report"` or `"ignore"`, so that the object around it is not lost. Unlike `@default`, it can be an object, and it is not part of the JSON Schema. It is reported as `defaultUsed`. The generator checks that a default fits the type, at every depth. Without the tag and the option, the generated code is the same as before.

### Patch Changes

- @xmlez/xsd@0.22.0
  - @xmlez/adapter@0.22.0
  - @xmlez/adapter-fast-xml-parser@0.22.0

## 0.21.1

### Patch Changes

- Updated dependencies [ba5c374]
  - @xmlez/adapter@0.21.1
  - @xmlez/xsd@0.21.1
  - @xmlez/adapter-fast-xml-parser@0.21.1

## 0.21.0

### Minor Changes

- e0511fb: Add the option `ordered` (`--ordered <type>`), for types whose elements lose their order: those with a sequence that repeats, such as `(term, definition)*`, or an element with more than one place. The types that it names have one array, `items`, for the elements whose order is lost, as for a repeated choice, and documents are written back in their order. `"*"` stands for every type that loses an order and can keep it. When a type loses its order in a base type, an error says which type to name too, if that helps. Without the option, the types and the warnings are the same as before.

### Patch Changes

- c8a8b39: Give a warning when an element between two places of an `xs:any` is written after the second one, such as when a base type and its extension both have an `xs:any` and the same element. The order was lost without a warning. The generated code is the same, but `--strict` now fails for such a schema.
- Updated dependencies [730a1f6]
  - @xmlez/xsd@0.21.0
  - @xmlez/adapter@0.21.0
  - @xmlez/adapter-fast-xml-parser@0.21.0

## 0.20.0

### Minor Changes

- ebac6dc: With `roundTrip`, a `restriction` in `simpleContent` is written back as a restriction, with its facets, its enumeration and its inline simple type, and so is an attribute with `use="prohibited"`, in simple and in complex content. Before, `generateXsd` wrote an extension without them, which accepted other documents, and did not compile when the restriction declared an attribute again. The types have the new tag `@xsdProhibited` for this, and `@xsdFacets` and `simpleType=` on a type. Without `roundTrip` they are the same as before.

  `generateXsd` reports these tags when they are on a type that it does not write as such a restriction.

### Patch Changes

- Updated dependencies [ebac6dc]
  - @xmlez/xsd@0.20.0
  - @xmlez/adapter@0.20.0
  - @xmlez/adapter-fast-xml-parser@0.20.0

## 0.19.0

### Minor Changes

- 88b0342: `@xmlez/xsd-codegen` has the option `numbers: "exact"` (`--numbers exact`), which keeps every digit of a number: `long`, `integer` and the like become `bigint`, unless their facets leave only integers that `number` has, and `decimal` becomes a `string` with `@xmlDecimal`. The default, `"native"`, writes the same as before.

  `generateXsd` in `@xmlez/xsd` keeps the digits of an integer in `@default` and `@const` that `number` cannot hold. It was rounded before.

### Patch Changes

- Updated dependencies [88b0342]
  - @xmlez/xsd@0.19.0
  - @xmlez/adapter@0.19.0
  - @xmlez/adapter-fast-xml-parser@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [3ea5061]
- Updated dependencies [038da5a]
- Updated dependencies [f640819]
  - @xmlez/adapter@0.18.0
  - @xmlez/xsd@0.18.0
  - @xmlez/adapter-fast-xml-parser@0.18.0

## 0.17.0

### Patch Changes

- @xmlez/adapter@0.17.0
  - @xmlez/adapter-fast-xml-parser@0.17.0
  - @xmlez/xsd@0.17.0

## 0.16.0

### Minor Changes

- 9cd2cb0: `onReport` is told of the `xsi:type` of an element with `xsi:nil="true"` when it
  is lost, with the reason `unknownAttribute`. It was left out without a report,
  although the element that is written back can be invalid without it. Parsers for
  types with nil elements have to be generated again, and can then give new reports
  for the same documents. What is read and written stays the same.
- b6befa9: A parser can leave out an extension that its types do not know. With the new
  option `openGroups` (`--open-groups`), `xsd-codegen` writes the new tag
  `@xmlOpenGroup` on required references to abstract elements. For those, the new
  read option `unknownMembers: "leaveOut"` leaves out the element around a member
  of a foreign namespace and tells `onReport` of the member, where the parser would
  reject the document. What is left out is lost when the document is written again.
  Without the option, and for types without the tag, nothing changes.

### Patch Changes

- Updated dependencies [46f95af]
- Updated dependencies [9242615]
- Updated dependencies [b6befa9]
  - @xmlez/adapter-fast-xml-parser@0.16.0
  - @xmlez/adapter@0.16.0
  - @xmlez/xsd@0.16.0

## 0.15.0

### Minor Changes

- dad46ed: The attributes of an element with `xsi:nil="true"`, such as a `nilReason`, can be kept.

  - **xsd-codegen:** the option `nilAttributes: "drop" | "keep"`, and `--nil-attributes` on the command line. With `"keep"`, a nillable element whose type has attributes is `Depth | DepthNil` in place of `Depth | null`, and the `@xmlNil` members of unions have the attributes too. The default is `"drop"`, which leaves the output as it is.
  - **xml-docs:** a union of one type, or of several that `@xmlType` tells apart, can have an `@xmlNil` member without `@xmlKind`. The message for `@xmlNil` without `@xmlKind` names such a union as well.
  - **xsd:** `generateXsd` writes `nillable="true"` for an element with such a union.

  With `"keep"`, a nil element without a required attribute is an error, and code tests `"nil" in depth` in place of `depth === null`.

### Patch Changes

- Updated dependencies [dad46ed]
- Updated dependencies [531bf2a]
  - @xmlez/xsd@0.15.0
  - @xmlez/adapter@0.15.0
  - @xmlez/adapter-fast-xml-parser@0.15.0

## 0.14.0

### Minor Changes

- 45305b0: The text of mixed types has one property, with a name of its own. Schemas such as XHTML 1.0 Strict got types that xml-docs rejects:

  - A mixed type that extends a mixed type and adds only attributes no longer gets a second text property.
  - Text beside an attribute named `value` is `valueText`. The attribute keeps `value`.

  A mixed type with a content model without elements, such as an empty `xs:sequence`, now has its text in `value`, or in `valueText` when a type that extends it has a property named `value` (`valueText2` when one has a `valueText` too). The text was lost.

  **Code can stop compiling**, since two kinds of types lose `value`. The text was taken out of its place there, and `x<y/>z` was written back as `xz<y/>`. It is now in `content`, in its place:

  - a mixed type that extends a mixed type with an `xs:any`, and adds only attributes;
  - an abstract mixed type without a content model that other types extend with an `xs:any`, such as `AbstractMetaDataType` of GML 3.1.1.

  Whether a type has a text property, and its name, can depend on the types that extend it: adding a schema to a set can remove `value` from a type, or rename it to `valueText` or `valueText2`.

- a71a83e: `xs:redefine` keeps what the original component has. A redefinition refers to the original by its own name, and that was read as the redefinition itself: attributes, elements and enumerations were lost, and an extension gave `interface T extends T`, which does not compile. The original of a complex type is now a type of its own:

  ```ts
  export interface T extends TOriginal {
    /** @xmlAttribute */
    readonly added?: string;
  }
  ```

  In `@xmlez/xsd`, a component from `xs:redefine` has the one it replaces in the new property `redefines`. `loadSchemaSet` gives a warning when there is no original, and when two redefinitions of the same component do not build on each other.

- 9bfc2d8: An enumeration that restricts a union such as `xs:integer xs:string` no longer rejects valid values. With `1` and `x` listed, `01` is valid too, since it is the same number, but the parser rejected it. The type is now `string` when a listed value is read as a number or a boolean:

  ```ts
  export type S = string; // was: "1" | "x"
  ```

  **Code can stop compiling**, such as a `switch` over the values of such a type. The values are no longer checked, which a new warning says:

  ```text
  simpleType "S": its values are not checked, since "1" can be written in other ways
  ```

  The type stays a union of strings when no number or boolean is listed, and when a member such as `xs:string` comes first. With `roundTrip`, `generateXsd` writes a type that became `string` without its enumeration.

- 26bb497: An enumeration that restricts a union of numbers and strings keeps the strings it lists. It became `number`, and the parser rejected its strings:

  ```ts
  export type SmallSize = number | "x"; // was: number
  ```

  It is only strings, such as `"x"`, when no number is listed.

  **A value can change from a number to a string**, which a type-check does not always show: when the union itself has a string such as `"1"`, and the enumeration lists it, the type is `number | "1"`, and the value `1` of a document is read as `"1"`. Code such as `size === 1` still compiles then, and is no longer true. Values of the union itself are read like this already.

### Patch Changes

- bd8f59f: A schema document that is both imported and included no longer gives a false `Duplicate …` warning for each of its components. When such a document is redefined with `xs:redefine` or `xs:override`, the result no longer depends on the order of the imports. Real duplicates still give a warning.
- Updated dependencies [bd8f59f]
- Updated dependencies [a71a83e]
  - @xmlez/xsd@0.14.0
  - @xmlez/adapter@0.14.0
  - @xmlez/adapter-fast-xml-parser@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [e6d6101]
  - @xmlez/adapter@0.13.0
  - @xmlez/adapter-fast-xml-parser@0.13.0
  - @xmlez/xsd@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [cb2d20e]
- Updated dependencies [6ddcacc]
  - @xmlez/xsd@0.12.0
  - @xmlez/adapter@0.12.0
  - @xmlez/adapter-fast-xml-parser@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [114262c]
  - @xmlez/adapter@0.11.0
  - @xmlez/xsd@0.11.0
  - @xmlez/adapter-fast-xml-parser@0.11.0

## 0.10.0

### Minor Changes

- 867dfcb: Large integers no longer change silently when they are read. A `number` cannot hold every integer beyond 9007199254740991, so `9007199254740993` became `9007199254740992`.

  **xml-docs:** a property can have the type `bigint`, which keeps every digit, also in arrays and with string literals (`bigint | "all"`). The new tag `@xmlInteger` on a `number` makes an integer that `number` would change an error, such as `/order/id: 9007199254740993 cannot be read exactly as a number`. Integers of such a property are written with all their digits, not with an exponent. A `number` without the tag is read and written as before.

  **adapter:** the new read option `inexactIntegers: "round"` reads the nearest number instead of the error.

  **xsd-codegen:** every property with an integer type gets `@xmlInteger`. The TypeScript types do not change. **With a parser generated again, a document with an integer that `number` would change is now an error**; use the read option to read it as before. The generated parser then uses `BigInt`, which needs ES2020.

  **xsd:** `generateXsd` writes `xs:integer` for a `bigint`, and for a `number` with `@xmlInteger`; JSON Schema tags such as `@minimum` still choose a narrower type.

### Patch Changes

- Updated dependencies [9576920]
- Updated dependencies [867dfcb]
- Updated dependencies [c2cafb4]
- Updated dependencies [ecf5588]
  - @xmlez/adapter-fast-xml-parser@0.10.0
  - @xmlez/adapter@0.10.0
  - @xmlez/xsd@0.10.0

## 0.9.0

### Minor Changes

- 447d386: `xsi:type` and `xsi:nil` are read and written on the elements of repeated choices and mixed content, and `xsi:nil` on those of substitution groups. Before, the content of a derived type was dropped, and a nil element was read as an empty one, or was an error.

  **xml-docs:** a union can have several members with the same `@xmlKind` for one element. `@xmlType` tells them apart by `xsi:type`, and a member with a property of type `true` with the new tag `@xmlNil` stands for the element with `xsi:nil="true"`. Check for it with `"nil" in item`.

  **This changes types written by hand whose members all have both `@xmlKind` and `@xmlType`.** Now `@xmlKind` wins, and the elements have the name of the kind. Before, `@xmlType` won, and the element had the name of the property. The element name changes for reading and for writing, so an optional property can be left out without an error. A union with `null` of such members is reported. Remove `@xmlKind` from the members to keep the name of the property.

  **xsd-codegen:** a nillable element in a union gets a member such as `EntryANil`, and a local element whose type has derived types gets one for each type, such as `EntryADerived`. Only such unions change. Code that uses them can stop compiling, since the nil member has no content. An `xsi:type` that the schema does not have is an error there, as it is for an element on its own. The warning that an element loses `xsi:type` or `xsi:nil` in a union is gone, since it no longer does.

  **xsd:** `generateXsd` writes one element for the members of one element, with `nillable="true"` when one of them is nil.

### Patch Changes

- Updated dependencies [447d386]
  - @xmlez/xsd@0.9.0
  - @xmlez/adapter@0.9.0
  - @xmlez/adapter-fast-xml-parser@0.9.0

## 0.8.0

### Minor Changes

- 3673b35: Elements that a base type and its extension both have are all read and written.

  An extension's property replaced the base type's when both had the same name. Valid documents were rejected with `expected at most one <a>, found 2`, content was lost without an error, or the types did not compile. Now:

  - the same element becomes one array, with the occurrences of both added up. When it is a single value in the base type, the extension is written with the base type's properties copied and without `extends`, since TypeScript does not allow the array there;
  - substitution groups and repeated choices that share an element become one array, across base types and for two references to a substitution group in one type;
  - anything else with the same name, such as an attribute and an element or elements of two namespaces, gets another name in the extension, such as `xElement`.

  Only types of schemas with such a clash change. For those, code that uses the types can stop compiling: a type can lose its `extends`, a single value can become an array, and a property can get another name.

  With `roundTrip`, a type without `extends` has the new tag `@xsdExtension <QName>`, and the properties copied from its base type have `@xsdInherited`. `generateXsd` of `@xmlez/xsd` reads both and writes the extension.

- 1400882: There is a warning for every content model whose elements can be written back in another order than a document has them.

  New are warnings for:

  - a repeated sequence, such as `(term, definition)*`: `the order of elements in a repeated sequence is not kept`;
  - an element with more than one place, such as `a, b, a`, or a choice of `(a, b)` and `(b, c, a)`: `the order of an element with more than one place in the content is not kept: "a"`;
  - mixed content that repeats a choice of elements and an `xs:any`, which gets the existing warning for a repeated choice.

  The generated types are the same. With `--strict`, a schema that passed before can fail because of a new warning.

- 0004073: An element that is on its own in the content and also in a repeated choice or a substitution group no longer gives types that xml-docs rejects with `Duplicate element name`.

  The element is read by one array of the union, in one type and across base types. For `(a|b)*, z, a` it is `items: readonly (RA | RB)[]`, which also has the last `a`. The array does not keep the place of the elements between its parts: `z` is written after it, so the document that is written back is not valid. There is a warning for that: `the order of an element with more than one place in the content is not kept: "a"`.

  A member of a union supports neither `xsi:type` nor `xsi:nil`, so an element that supported them on its own gets a warning when it becomes part of the array: `xsi:nil is not supported for an element that is also in a union of elements: "a"`.

  Types that xml-docs accepted before do not change. `a, (a|b)*` in one type still has an array for each element.

### Patch Changes

- Updated dependencies [3673b35]
  - @xmlez/xsd@0.8.0
  - @xmlez/adapter@0.8.0
  - @xmlez/adapter-fast-xml-parser@0.8.0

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

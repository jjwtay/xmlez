# @xmlez/xml-docs

## 0.22.0

### Minor Changes

- f272ae9: Add the tag `@xmlDefault` to `xml-docs`, and the option `xmlDefaults` (`--xml-default "<type>/<element>=<JSON>"`) to `xsd-codegen`, which writes it. The tag says what a parser fills in for a required attribute or element that is missing or cannot be read, with `errors: "report"` or `"ignore"`, so that the object around it is not lost. Unlike `@default`, it can be an object, and it is not part of the JSON Schema. It is reported as `defaultUsed`. The generator checks that a default fits the type, at every depth. Without the tag and the option, the generated code is the same as before.

### Patch Changes

- @xmlez/adapter@0.22.0

## 0.21.1

### Patch Changes

- ba5c374: With `errors: "report"` and `unknownMembers: "leaveOut"` together, report an unknown member of a property with `@xmlOpenGroup` as `unknownElement`, with its own path, as with `"leaveOut"` alone. The element around it was reported as `invalid`, so a valid extension looked like an error, and other errors in that element had no report. Generate your parsers again to get this. What is read stays the same, but the reasons and paths of these reports change. Where a document has more elements than allowed, one with only an unknown member has no `invalid` any more, and when it comes before the one that is read, neither has a `tooMany`.
- Updated dependencies [ba5c374]
  - @xmlez/adapter@0.21.1

## 0.21.0

### Patch Changes

- 730a1f6: Count the elements with the same name in the paths of errors and reports, also in the array of a repeated choice, of `ordered` and of mixed content. For `(a | n)+`, the first `n` after two `a` is now `/r/n[0]`, and was `/r/n[2]`: the index counted all elements of the array. Two elements of an array never have the same path, so `gml:Curve` and `aixm:Curve` in one are `Curve[0]` and `Curve[1]`, as before. Generate your parsers again to get this. What is read and written stays the same, but the index in these paths changes.
- @xmlez/adapter@0.21.0

## 0.20.0

### Patch Changes

- @xmlez/adapter@0.20.0

## 0.19.0

### Patch Changes

- @xmlez/adapter@0.19.0

## 0.18.0

### Minor Changes

- 3ea5061: Generated parsers take about 30 to 55% less time. Generate yours again to get this. They need this version of `@xmlez/adapter` to compile.

  - The read option `errors` takes `"ignore"`: it reads the same as `"report"`, without making reports and without `onReport`. Code that passes `XmlReadOptions["errors"]` on to something that takes only `"throw" | "report"` has to allow for it.
  - `getAttributes` keeps an attribute named `__proto__`, which was lost without a report. Parsers now read it, keep it with `@xmlAnyAttribute` or report it, also those that were generated before, and new builders write it back. With `@xmlez/adapter-fast-xml-parser` it is still dropped.
  - Read options that are inherited from another object now also count inside of elements that can be left out with `errors: "report"`.

### Patch Changes

- Updated dependencies [3ea5061]
  - @xmlez/adapter@0.18.0

## 0.17.0

### Patch Changes

- @xmlez/adapter@0.17.0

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

- Updated dependencies [9242615]
- Updated dependencies [b6befa9]
  - @xmlez/adapter@0.16.0

## 0.15.0

### Minor Changes

- dad46ed: The attributes of an element with `xsi:nil="true"`, such as a `nilReason`, can be kept.

  - **xsd-codegen:** the option `nilAttributes: "drop" | "keep"`, and `--nil-attributes` on the command line. With `"keep"`, a nillable element whose type has attributes is `Depth | DepthNil` in place of `Depth | null`, and the `@xmlNil` members of unions have the attributes too. The default is `"drop"`, which leaves the output as it is.
  - **xml-docs:** a union of one type, or of several that `@xmlType` tells apart, can have an `@xmlNil` member without `@xmlKind`. The message for `@xmlNil` without `@xmlKind` names such a union as well.
  - **xsd:** `generateXsd` writes `nillable="true"` for an element with such a union.

  With `"keep"`, a nil element without a required attribute is an error, and code tests `"nil" in depth` in place of `depth === null`.

- 531bf2a: Generated parsers are faster and smaller. Generate the parsers again to get this. What they read and write, the errors and the reports stay the same, and so do the types.

  - Each reader goes through the children of an element once, and not once for each property.
  - Each full name (`{urn:x}name`) is written once in a module, as a constant.
  - One helper leaves out the members that are absent.

  The parser of `@xmlez/xsd` is generated again with this.

### Patch Changes

- 1eafca9: A type with `@xmlNil` and `@xmlAnyAttribute` no longer keeps `xsi:nil` among the other attributes too. When a document had another prefix than `xsi` for it, `xsi:nil` was written twice, which is not well-formed.

  `<e i:nil="true"/>` is now read as `{ nil: true }`, without `"i:nil"` in the property for the other attributes. The other attributes stay, also `xsi:type`, and so does a namespace declaration on the element itself. A nil type that has `@xmlRoot` and is read from an element with `xsi:nil="false"` is written with `xsi:nil="true"`, as its type says. Before, that value was kept with the prefix `xsi`. For the same reason `xsi:nil="1"` is written as `xsi:nil="true"`, which means the same.

- @xmlez/adapter@0.15.0

## 0.14.0

### Patch Changes

- @xmlez/adapter@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [e6d6101]
  - @xmlez/adapter@0.13.0

## 0.12.0

### Minor Changes

- cb2d20e: Generated parsers and builders use the forms of numbers of XML Schema instead of those of JavaScript.

  - `INF`, `-INF` and `NaN` are read as numbers. They were errors, and still are for a property with `@xmlInteger`. **A `number` that comes from a document can now be `Infinity` or `NaN`.**
  - `Infinity`, `0x10`, `0b1` and `0o7` are errors. They were read as numbers, and are not valid in any numeric type.
  - Infinite numbers are written as `INF` and `-INF`, not as `Infinity`.
  - Small and large numbers are written without an exponent: `0.0000001`, not `1e-7`, which is not a valid `xs:decimal`. Numbers with an exponent are still read.

  Generate parsers again to get this.

- 6ddcacc: A `string` with the new tag `@xmlDecimal` is a decimal that keeps its digits:

  ```ts
  /** @xmlDecimal */
  amount: string; // "1.50"
  ```

  The parser rejects a text that is not a decimal, such as `1e3` or `abc`. `generateXsd` writes `xs:decimal`.

### Patch Changes

- Updated dependencies [6ddcacc]
  - @xmlez/adapter@0.12.0

## 0.11.0

### Minor Changes

- 114262c: Generated parsers can read documents that have errors. One bad value rejected the whole document. With the new read option `errors: "report"`, what cannot be read is left out and reported to `onReport`:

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

### Patch Changes

- Updated dependencies [114262c]
  - @xmlez/adapter@0.11.0

## 0.10.0

### Minor Changes

- 867dfcb: Large integers no longer change silently when they are read. A `number` cannot hold every integer beyond 9007199254740991, so `9007199254740993` became `9007199254740992`.

  **xml-docs:** a property can have the type `bigint`, which keeps every digit, also in arrays and with string literals (`bigint | "all"`). The new tag `@xmlInteger` on a `number` makes an integer that `number` would change an error, such as `/order/id: 9007199254740993 cannot be read exactly as a number`. Integers of such a property are written with all their digits, not with an exponent. A `number` without the tag is read and written as before.

  **adapter:** the new read option `inexactIntegers: "round"` reads the nearest number instead of the error.

  **xsd-codegen:** every property with an integer type gets `@xmlInteger`. The TypeScript types do not change. **With a parser generated again, a document with an integer that `number` would change is now an error**; use the read option to read it as before. The generated parser then uses `BigInt`, which needs ES2020.

  **xsd:** `generateXsd` writes `xs:integer` for a `bigint`, and for a `number` with `@xmlInteger`; JSON Schema tags such as `@minimum` still choose a narrower type.

- 3cab36d: An `@xml*` tag in a comment that starts after other code on its line, as in `{ /** @xmlAttribute */ id: string }`, is now an error: `@xmlAttribute is ignored: start its comment on a new line`. TypeScript does not give such a comment to the property or type, so the tag had no effect, and nothing said so. This also replaces the errors that hid the cause, such as `No @xmlRoot types found`.

  **Types that have such a tag do not generate until its comment is on a new line.** Types from xsd-codegen are not affected.

- ecf5588: Generated parsers can tell what they leave out. They read what the types have, and an unknown element, attribute or text was lost without a signal. The new read option `onReport` is called for each, with a `reason`, the `path`, the `name` and a `message`:

  ```ts
  parseKml(xml, adapter, {
    onReport: ({ path, message }) => console.warn(`${path}: ${message}`),
  });
  // /kml/Placemark/LookAt/roll: unknown element
  ```

  It is also called for what `emptyScalars: "absent"` and `preferElements` leave out. What is read does not change. Later versions can add reasons, so handle one that you do not know as well.

  Generate parsers again to use it.

### Patch Changes

- c2cafb4: Names that every JavaScript object has, such as `toString` and `constructor`, are no longer mistaken for values:

  - An `xsi:type` with such a name is an `unknown xsi:type` error. `xsi:type="constructor"` was read as raw XML nodes, without an error, and others threw a `TypeError`.
  - An attribute with such a name that is absent is read as absent, and not as a function.
  - A builder no longer writes the text of a function for an optional property with such a name that is absent. The getters of classes are still written.
  - A prefix with such a name that is not declared is treated as not declared.

  Generate parsers again to get this.

- Updated dependencies [867dfcb]
- Updated dependencies [ecf5588]
  - @xmlez/adapter@0.10.0

## 0.9.0

### Minor Changes

- 447d386: `xsi:type` and `xsi:nil` are read and written on the elements of repeated choices and mixed content, and `xsi:nil` on those of substitution groups. Before, the content of a derived type was dropped, and a nil element was read as an empty one, or was an error.

  **xml-docs:** a union can have several members with the same `@xmlKind` for one element. `@xmlType` tells them apart by `xsi:type`, and a member with a property of type `true` with the new tag `@xmlNil` stands for the element with `xsi:nil="true"`. Check for it with `"nil" in item`.

  **This changes types written by hand whose members all have both `@xmlKind` and `@xmlType`.** Now `@xmlKind` wins, and the elements have the name of the kind. Before, `@xmlType` won, and the element had the name of the property. The element name changes for reading and for writing, so an optional property can be left out without an error. A union with `null` of such members is reported. Remove `@xmlKind` from the members to keep the name of the property.

  **xsd-codegen:** a nillable element in a union gets a member such as `EntryANil`, and a local element whose type has derived types gets one for each type, such as `EntryADerived`. Only such unions change. Code that uses them can stop compiling, since the nil member has no content. An `xsi:type` that the schema does not have is an error there, as it is for an element on its own. The warning that an element loses `xsi:type` or `xsi:nil` in a union is gone, since it no longer does.

  **xsd:** `generateXsd` writes one element for the members of one element, with `nillable="true"` when one of them is nil.

### Patch Changes

- @xmlez/adapter@0.9.0

## 0.8.0

### Patch Changes

- @xmlez/adapter@0.8.0

## 0.7.2

### Patch Changes

- c7bc28d: Building is faster for modules with an `@xmlAny` or `@xmlAnyAttribute` property or a type chosen by `xsi:type`, and with the `prefixes` option.

  Since 0.7.0, the build functions of such modules searched every element for namespace declarations. They no longer do that for elements without attributes, which have none. The documents that they write are the same. Generate the modules again to get this. `buildSchema` of `@xmlez/xsd` has it too.

- 1ea1c89: An attribute value that starts with `{type}` is written like any other.

  Since 0.7.0, the build functions of modules with an `@xmlAny` or `@xmlAnyAttribute` property or a type chosen by `xsi:type`, and all of them with the `prefixes` option, took such a value for the name of a type. The `{type}` was left out of an attribute that the types declare, and the element could get another prefix or an `xmlns=""`, also for an attribute that is kept by `@xmlAnyAttribute`. Generate the modules again to get the fix. `buildSchema` of `@xmlez/xsd` has it too.

- @xmlez/adapter@0.7.2

## 0.7.1

### Patch Changes

- 8ad8e19: A property that several types of an intersection declare is read and written as its last declaration says, as when an interface redeclares it.

  The tags of all declarations were collected, so `B & { … }` was rejected with `Only one of … may be used` when both had an `@xmlAny`, `@xmlAnyAttribute` or `@xmlAttribute` property of the same name. The types that `@xmlez/xsd-codegen` writes with `style: "type"` have those when a base type and its extension both have an `xs:any` or `xs:anyAttribute`. An element was read in the namespace of the first declaration, so its content could be lost without an error.

  A hand-written intersection that declares an element twice can now write it in another place or namespace: those of the last declaration.

- @xmlez/adapter@0.7.1

## 0.7.0

### Minor Changes

- 5262644: Generated build functions take write options, with which a caller chooses the prefix of a namespace, or none.

  - `@xmlez/adapter`: the new type `XmlWriteOptions`, with `prefixes`: the prefix to write for a namespace, by its URI. `""` makes it the default namespace, so `buildBook(book, adapter, { prefixes: { "urn:example:books": "" } })` writes `<book xmlns="urn:example:books" …>` and not `<b:book …>`.
  - `@xmlez/xml-docs`: every generated build function has the optional third argument. Without it, documents are written as before. Generated modules import `XmlWriteOptions`, so they need this version of the adapter package, and a module given with `--adapter-module` has to export it. Regenerate parsers to get the option.
  - `@xmlez/xsd`: `buildSchema` has it too.

### Patch Changes

- Updated dependencies [5262644]
  - @xmlez/adapter@0.7.0

## 0.6.1

### Patch Changes

- 33e3d77: Namespace declarations kept by an `@xmlAnyAttribute` property no longer break the document that is built.

  - `@xmlez/xml-docs`: a document that used one of the builder's prefixes for another namespace was written with elements in the wrong namespace, and could lose content when it was read again. A document in an old namespace, read with `namespaceAliases`, was written in the old one. The kept declaration is now replaced when no kept attribute uses it; otherwise the builder's names take another prefix there. An element in no namespace is written with `xmlns=""` where a kept default declaration would apply to it. A kept attribute whose prefix is declared on an element that does not keep attributes now gets that declaration in its property (`"xmlns:o": "urn:o"` beside `"o:k": "1"`); it was written without one, which namespace-aware parsers reject. Regenerate parsers to get the fix. Generated modules without `@xmlAnyAttribute` do not change.
  - `@xmlez/xsd`: the schema parser is regenerated, so it has the same fix.

- @xmlez/adapter@0.6.1

## 0.6.0

### Minor Changes

- b251433: Generated parsers can keep one element of a union when a document has more than one, with the `preferElements` read option.

  - `@xmlez/adapter`: `XmlReadOptions` gains `preferElements`, a list of element names (`{namespace-uri}name`), empty by default.
  - `@xmlez/xml-docs`: real KML files have both `<altitudeMode>` and `<gx:altitudeMode>`, where the schema allows one, and were rejected. With `parseKml(xml, adapter, { preferElements: ["{http://www.opengis.net/kml/2.2}altitudeMode"] })`, the listed element is read and the other is left out, without being read or reported. It is still an error when none or several of the elements found are listed, or when the listed one is empty and read as absent. Without the option nothing changes. Regenerate parsers to get the option.
  - `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same option.

### Patch Changes

- fb8a6d1: Tell elements with the same local name apart in the error for more than one element of a union. With `<altitudeMode>` and `<gx:altitudeMode>` in one element, the message was `expected at most one of <altitudeMode>, <altitudeMode>, found 2`. Names that several members share are now given with their namespace, as in `<{http://www.opengis.net/kml/2.2}altitudeMode>`; other names are as before. Regenerate parsers to get the new message.

  - `@xmlez/xsd`: the schema parser is regenerated.

- Updated dependencies [b251433]
  - @xmlez/adapter@0.6.0

## 0.5.1

### Patch Changes

- d12fede: Leave an empty element out with `emptyScalars: "absent"` when it is read as an object with a required `@xmlText` number, boolean or enumeration. `<altitudeMode/>` was left out when its property was a scalar, but threw `missing required value` when its type was an object, as in a union of elements.

  - The element is left out of an optional property, a repeated element, an `@xmlList`, a union, mixed content and an `xsi:type` union. A required element or a root that is empty is still an error.
  - It is still an error when the element has child elements, or an attribute that its type reads, since that would be lost. Namespace declarations and `xsi:` attributes do not count.
  - Without the option nothing changes. Regenerate parsers to get the fix.
  - `@xmlez/adapter`: the documentation of `XmlReadOptions` describes this.

- Updated dependencies [d12fede]
  - @xmlez/adapter@0.5.1

## 0.5.0

### Minor Changes

- af6e3cb: Generated parse functions take read options, the first of which reads booleans in any capitalisation.

  - `@xmlez/adapter`: the new `XmlReadOptions` type, with one option so far. `booleans: "ignoreCase"` reads other capitalisations of `true` and `false`, such as `True` and `TRUE`; the default, `"exact"`, reads `true`, `false`, `1` and `0` as before. Other words, such as `yes`, are errors with either.
  - `@xmlez/xml-docs`: a generated `parse<Type>` function takes the options as an optional third argument, `parseKml(xml, adapter, { booleans: "ignoreCase" })`. Without it nothing changes. The options change what is read, not what is written: build functions are as before and write `true` and `false`. Generated modules now import the `XmlReadOptions` type from the adapter module, so a module named with `--adapter-module` or `adapterModule` must export it. Regenerate parsers to get the argument.
  - `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same options.

- b6b11e2: Generated parsers can read an empty number, boolean or enumeration as absent, with the `emptyScalars` read option.

  - `@xmlez/adapter`: `XmlReadOptions` gains `emptyScalars`, `"error"` (the default) or `"absent"`.
  - `@xmlez/xml-docs`: with `parseKml(xml, adapter, { emptyScalars: "absent" })`, an element, attribute or `@xmlText` value of a number, boolean or enumeration type that has no text, or only spaces, tabs and line breaks, is read as if it were not there. `<drawOrder/>` used to throw `expected a number, got ""`. An optional one is left out of the result, a required one is a `missing required value` error, and in a repeated element or an `@xmlList` the empty occurrences are left out. Strings, list values and enumerations that have an empty value are not affected, and `xsi:nil="true"` is still read as `null`. Without the option nothing changes. Regenerate parsers to get the option.
  - `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same option.

- ab3b7e6: Generated parsers can read one namespace as another, with the `namespaceAliases` read option.

  - `@xmlez/adapter`: `XmlReadOptions` gains `namespaceAliases`, an object whose keys are namespaces read as the namespace that is their value.
  - `@xmlez/xml-docs`: `parseKml(xml, adapter, { namespaceAliases: { "http://earth.google.com/kml/2.1": "http://www.opengis.net/kml/2.2" } })` reads a document in the older namespace, which used to fail with `expected root`. An alias covers element names, prefixed attribute names and the type named by `xsi:type`. The key `""` stands for names in no namespace, so a document with no namespace declaration can be read; it does not cover attributes without a prefix. A value of `""` is not allowed, and the parse function throws a `TypeError` before it reads the document. Aliases are not chained. Raw `@xmlAny` content and `@xmlAnyAttribute` entries are kept as written, with the namespaces the document declared, and build functions write the namespaces of the types as before. Regenerate parsers to get the option.
  - `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same option.

### Patch Changes

- 3151953: Generated parsers read a boolean that has white space around it.

  - `@xmlez/xml-docs`: a boolean element, attribute or text with spaces, tabs or line breaks around the value is read, as `xs:boolean` allows: `<visibility> 1 </visibility>`, or `true` on a line of its own, used to throw `expected a boolean`. Only the white space XML Schema collapses is ignored (space, tab, line feed and carriage return), so a no-break space around the value is still an error. Numbers and the `xsi:nil` and `xsi:type` values are read as before. Regenerate parsers to get the fix.
  - `@xmlez/xsd`: the schema parser is regenerated, so boolean attributes such as `mixed=" true "` are read in the same way.

- dd200c0: An element read through an `xsi:type` union is no longer also kept in the type's `@xmlAny` property.

  A type with both a property that is a union chosen by `xsi:type` and an `@xmlAny` property read the union's element twice: as the typed value, and once more as raw content. A build then wrote the element twice, so a document that was read and built again gained a copy of it. Parsed values change: the `@xmlAny` property no longer holds those elements. Regenerate parsers to get the fix.

- Updated dependencies [af6e3cb]
- Updated dependencies [b6b11e2]
- Updated dependencies [ab3b7e6]
  - @xmlez/adapter@0.5.0

## 0.4.0

### Minor Changes

- fe79baa: Raw `@xmlAny` content is written with the namespace declarations it needs.

  - `@xmlez/xml-docs`: when the parser keeps an element in an `@xmlAny` property, it copies onto it the declarations in scope for the prefixes of its names (the element's, its attributes' and its descendants'), and the default namespace for names without a prefix. Such content used to be built with no declaration unless an `@xmlAnyAttribute` property happened to carry one along, so the XML was not namespace-well-formed: with types from the KML 2.2 schema, `<my:foo>` inside `<ExtendedData>` lost `xmlns:my`. Parsed values change: an element in an `@xmlAny` property gains `xmlns` or `xmlns:*` attributes when the declaration was made on an ancestor. Prefixes that appear only in values, such as `xsi:type="my:Foo"`, are not covered. Regenerate parsers to get the fix.
  - `@xmlez/xsd`: the schema parser is regenerated, so the raw content of `<xs:documentation>` and `<xs:appinfo>` carries its declarations in the same way.

### Patch Changes

- @xmlez/adapter@0.4.0

## 0.3.0

### Minor Changes

- c0906b6: Tell same-named elements of different namespaces apart in unions.

  - `@xmlez/xml-docs`: `@xmlKind` takes an optional element name (`/** @xmlKind altitudeMode */ kind: "gx:altitudeMode"`), so the kind no longer has to be the element's name; without one, the literal names the element as before. Two members of a union with the same kind are now reported even when their namespaces differ: the generated builder had duplicate `case` labels, did not type-check, and wrote the second element under the first one's name. Members with the same element name in the same namespace are reported as sharing the element name. The model's `ChoiceMember` has a `kind` property and `KindField` an `xmlName` property.
  - `@xmlez/xsd-codegen`: the `kindPrefixes` option (`--kind-prefix <namespace>=<prefix>`) prefixes the kinds of a namespace's elements, as in `"gx:Tour"`, and `kindNames` (`--kind-name <element>=<kind>`) sets the kind of single elements. Without them the output is unchanged, and two elements of a union that share a kind are reported as a warning, so `--strict` fails instead of writing types that xml-docs rejects.

### Patch Changes

- @xmlez/adapter@0.3.0

## 0.2.0

### Minor Changes

- 1a26a12: Support nil elements (`xsi:nil`).

  - `@xmlez/xml-docs`: an element whose type allows `null` (`note: string | null`, or `(string | null)[]` for a repeated element) reads `xsi:nil="true"` as `null` and writes `null` as an empty element with `xsi:nil="true"`. `null` on an attribute, text, `@xmlList` or `@xmlKind` union is now reported; it used to be dropped from the type silently. The model's `ElementField` and `TypedField` have a `nillable` property.
  - `@xmlez/xsd-codegen`: `nillable="true"` elements become `T | null`.
  - `@xmlez/xsd`: schemas written from TypeScript get `nillable="true"` for elements whose type allows `null`.
  - `@xmlez/xml-docs`: fixes an unused `value` parameter in the writer of a type whose only property is a required `@xmlType`.

### Patch Changes

- @xmlez/adapter@0.2.0

## 0.1.0

### Minor Changes

- 98ed4bd: First release.

### Patch Changes

- Updated dependencies [98ed4bd]
  - @xmlez/adapter@0.1.0

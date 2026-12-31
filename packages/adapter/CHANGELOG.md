# @xmlez/adapter

## 0.22.0

No changes in this release.

## 0.21.1

### Patch Changes

- ba5c374: With `errors: "report"` and `unknownMembers: "leaveOut"` together, report an unknown member of a property with `@xmlOpenGroup` as `unknownElement`, with its own path, as with `"leaveOut"` alone. The element around it was reported as `invalid`, so a valid extension looked like an error, and other errors in that element had no report. Generate your parsers again to get this. What is read stays the same, but the reasons and paths of these reports change. Where a document has more elements than allowed, one with only an unknown member has no `invalid` any more, and when it comes before the one that is read, neither has a `tooMany`.

## 0.21.0

No changes in this release.

## 0.20.0

No changes in this release.

## 0.19.0

No changes in this release.

## 0.18.0

### Minor Changes

- 3ea5061: Generated parsers take about 30 to 55% less time. Generate yours again to get this. They need this version of `@xmlez/adapter` to compile.

  - The read option `errors` takes `"ignore"`: it reads the same as `"report"`, without making reports and without `onReport`. Code that passes `XmlReadOptions["errors"]` on to something that takes only `"throw" | "report"` has to allow for it.
  - `getAttributes` keeps an attribute named `__proto__`, which was lost without a report. Parsers now read it, keep it with `@xmlAnyAttribute` or report it, also those that were generated before, and new builders write it back. With `@xmlez/adapter-fast-xml-parser` it is still dropped.
  - Read options that are inherited from another object now also count inside of elements that can be left out with `errors: "report"`.

## 0.17.0

No changes in this release.

## 0.16.0

### Minor Changes

- 9242615: The new function `splitXml` cuts a large document into small ones that are
  complete, while it is read from a stream, or from chunks of text or bytes. So
  every adapter and every generated parser can read a document that is too large
  for the memory as a whole. A function says for each element whether it is a
  container, a part or something to repeat. `maxDocumentSize` limits what a source
  that is not trusted can make it hold. Nothing that exists changes.
- b6befa9: A parser can leave out an extension that its types do not know. With the new
  option `openGroups` (`--open-groups`), `xsd-codegen` writes the new tag
  `@xmlOpenGroup` on required references to abstract elements. For those, the new
  read option `unknownMembers: "leaveOut"` leaves out the element around a member
  of a foreign namespace and tells `onReport` of the member, where the parser would
  reject the document. What is left out is lost when the document is written again.
  Without the option, and for types without the tag, nothing changes.

## 0.15.0

No changes in this release.

## 0.14.0

No changes in this release.

## 0.13.0

### Minor Changes

- e6d6101: `replaceElements(document, replacements)` replaces elements of a document before it is read, for known content in elements that the types do not have, such as a vendor's wrapper around an element:

  ```ts
  const lenient: XmlAdapter = {
    parse: (xml) =>
      replaceElements(adapter.parse(xml), {
        "{urn:vendor}bundledItem": (element, { nameOf, attributesOf }) => …,
      }),
    serialize: (document) => adapter.serialize(document),
  };
  parseOrder(xml, lenient);
  ```

  Elements are found by their namespace, whatever prefix the document has. Generated parsers do not change.

## 0.12.0

### Patch Changes

- 6ddcacc: A `string` with the new tag `@xmlDecimal` is a decimal that keeps its digits:

  ```ts
  /** @xmlDecimal */
  amount: string; // "1.50"
  ```

  The parser rejects a text that is not a decimal, such as `1e3` or `abc`. `generateXsd` writes `xs:decimal`.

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

## 0.10.0

### Minor Changes

- 867dfcb: Large integers no longer change silently when they are read. A `number` cannot hold every integer beyond 9007199254740991, so `9007199254740993` became `9007199254740992`.

  **xml-docs:** a property can have the type `bigint`, which keeps every digit, also in arrays and with string literals (`bigint | "all"`). The new tag `@xmlInteger` on a `number` makes an integer that `number` would change an error, such as `/order/id: 9007199254740993 cannot be read exactly as a number`. Integers of such a property are written with all their digits, not with an exponent. A `number` without the tag is read and written as before.

  **adapter:** the new read option `inexactIntegers: "round"` reads the nearest number instead of the error.

  **xsd-codegen:** every property with an integer type gets `@xmlInteger`. The TypeScript types do not change. **With a parser generated again, a document with an integer that `number` would change is now an error**; use the read option to read it as before. The generated parser then uses `BigInt`, which needs ES2020.

  **xsd:** `generateXsd` writes `xs:integer` for a `bigint`, and for a `number` with `@xmlInteger`; JSON Schema tags such as `@minimum` still choose a narrower type.

- ecf5588: Generated parsers can tell what they leave out. They read what the types have, and an unknown element, attribute or text was lost without a signal. The new read option `onReport` is called for each, with a `reason`, the `path`, the `name` and a `message`:

  ```ts
  parseKml(xml, adapter, {
    onReport: ({ path, message }) => console.warn(`${path}: ${message}`),
  });
  // /kml/Placemark/LookAt/roll: unknown element
  ```

  It is also called for what `emptyScalars: "absent"` and `preferElements` leave out. What is read does not change. Later versions can add reasons, so handle one that you do not know as well.

  Generate parsers again to use it.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.2

No changes in this release.

## 0.7.1

No changes in this release.

## 0.7.0

### Minor Changes

- 5262644: Generated build functions take write options, with which a caller chooses the prefix of a namespace, or none.

  - `@xmlez/adapter`: the new type `XmlWriteOptions`, with `prefixes`: the prefix to write for a namespace, by its URI. `""` makes it the default namespace, so `buildBook(book, adapter, { prefixes: { "urn:example:books": "" } })` writes `<book xmlns="urn:example:books" …>` and not `<b:book …>`.
  - `@xmlez/xml-docs`: every generated build function has the optional third argument. Without it, documents are written as before. Generated modules import `XmlWriteOptions`, so they need this version of the adapter package, and a module given with `--adapter-module` has to export it. Regenerate parsers to get the option.
  - `@xmlez/xsd`: `buildSchema` has it too.

## 0.6.1

No changes in this release.

## 0.6.0

### Minor Changes

- b251433: Generated parsers can keep one element of a union when a document has more than one, with the `preferElements` read option.

  - `@xmlez/adapter`: `XmlReadOptions` gains `preferElements`, a list of element names (`{namespace-uri}name`), empty by default.
  - `@xmlez/xml-docs`: real KML files have both `<altitudeMode>` and `<gx:altitudeMode>`, where the schema allows one, and were rejected. With `parseKml(xml, adapter, { preferElements: ["{http://www.opengis.net/kml/2.2}altitudeMode"] })`, the listed element is read and the other is left out, without being read or reported. It is still an error when none or several of the elements found are listed, or when the listed one is empty and read as absent. Without the option nothing changes. Regenerate parsers to get the option.
  - `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same option.

## 0.5.1

### Patch Changes

- d12fede: Leave an empty element out with `emptyScalars: "absent"` when it is read as an object with a required `@xmlText` number, boolean or enumeration. `<altitudeMode/>` was left out when its property was a scalar, but threw `missing required value` when its type was an object, as in a union of elements.

  - The element is left out of an optional property, a repeated element, an `@xmlList`, a union, mixed content and an `xsi:type` union. A required element or a root that is empty is still an error.
  - It is still an error when the element has child elements, or an attribute that its type reads, since that would be lost. Namespace declarations and `xsi:` attributes do not count.
  - Without the option nothing changes. Regenerate parsers to get the fix.
  - `@xmlez/adapter`: the documentation of `XmlReadOptions` describes this.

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

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.0

No changes in this release.

## 0.1.0

### Minor Changes

- 98ed4bd: First release.

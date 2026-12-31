# @xmlez/xml-docs

Generate typed XML parsers and builders from your TypeScript types.

Annotate interfaces, type aliases or classes with `@xml*` JSDoc tags, run `xml-docs`, and get a
TypeScript module with a `parseX` and a `buildX` function for every root type.
The types are read with the TypeScript compiler API, so the generated code
always matches your declarations. Generated code does its XML work through any
[`XmlAdapter`](../adapter), so you choose the XML engine.

## Install

```sh
npm install --save-dev @xmlez/xml-docs typescript
npm install @xmlez/adapter @xmlez/adapter-fast-xml-parser
```

Requires Node.js 20+ and TypeScript 7.1+ (the native compiler's `typescript/sync` API).

## Example

Annotate the types:

```ts
// src/book.ts
/** @xmlRoot book */
export interface Book {
  /** @xmlAttribute */
  id: string;
  /** @xmlAttribute */
  format?: "hardcover" | "paperback";
  title: string;
  /** @xmlElement year */
  published?: number;
  /**
   * @xmlList authors
   * @xmlItem author
   */
  authors: Author[];
}

export interface Author {
  /** @xmlAttribute */
  role?: "writer" | "editor";
  /** @xmlText */
  name: string;
}
```

Generate the module:

```sh
npx xml-docs src/book.ts --out src/book.xml.ts
```

Use it with an adapter:

```ts
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

import { buildBook, parseBook } from "./book.xml.js";

const book = parseBook(
  `<book id="b1" format="paperback">
     <title>Dune</title>
     <year>1965</year>
     <authors><author role="writer">Frank Herbert</author></authors>
   </book>`,
  fastXmlParserAdapter,
);
// {
//   id: "b1",
//   format: "paperback",
//   title: "Dune",
//   published: 1965,
//   authors: [{ role: "writer", name: "Frank Herbert" }],
// }

buildBook(book, fastXmlParserAdapter);
// '<book id="b1" format="paperback"><title>Dune</title><year>1965</year><authors><author role="writer">Frank Herbert</author></authors></book>'
```

Invalid documents throw an [`XmlDataError`](../adapter#errors) that names the
location, with the location and the reason also as `path` and `reason`:

```ts
import { XmlDataError } from "@xmlez/adapter";

try {
  parseBook(`<book id="b1"><title>Dune</title><year>soon</year><authors/></book>`, adapter);
} catch (error) {
  if (error instanceof XmlDataError) {
    error.message; // '/book/year: expected a number, got "soon"'
    error.path; // "/book/year"
    error.reason; // 'expected a number, got "soon"'
  }
}
```

Malformed XML is the adapter's `XmlParseError` instead.

## Read options

A parse function reads a document exactly as the types say. Documents in the
wild differ in small ways, so it takes an optional third argument,
[`XmlReadOptions`](../adapter#read-options), that relaxes how it reads. Without
it, or with `{}`, nothing changes.

```ts
parseKml(xml, adapter, {
  namespaceAliases: { "http://earth.google.com/kml/2.1": "http://www.opengis.net/kml/2.2" },
  booleans: "ignoreCase",
  emptyScalars: "absent",
});
```

| Option             | Values                                      | Meaning                                                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `namespaceAliases` | an object (default `{}`)                    | Namespaces read as another one: a name in a namespace that is a key is read as the same name in the namespace that is its value. See [Namespace aliases](#namespace-aliases).                                                                                                     |
| `booleans`         | `"exact"` (default), `"ignoreCase"`         | `"exact"` reads `true`, `false`, `1` and `0`. `"ignoreCase"` also reads other capitalisations of `true` and `false`, such as `True` and `TRUE`. Other words (`yes`, `on`) stay errors.                                                                                            |
| `emptyScalars`     | `"error"` (default), `"absent"`             | What an empty number, boolean or enumeration is read as. `"error"` throws; `"absent"` reads it as if it were not there. See [Empty values](#empty-values).                                                                                                                        |
| `inexactIntegers`  | `"error"` (default), `"round"`              | What an integer that a `number` would change is read as, where the type says `@xmlInteger`. `"error"` throws; `"round"` reads the nearest number. See [Integers](#integers).                                                                                                      |
| `preferElements`   | a list of names (default `[]`)              | The elements to keep when there is more than one element of a union where at most one is expected. See [Preferred elements](#preferred-elements).                                                                                                                                 |
| `onReport`         | a function (default none)                   | Called for what the document has and the result does not. See [Reports](#reports).                                                                                                                                                                                                |
| `errors`           | `"throw"` (default), `"report"`, `"ignore"` | What happens to content that does not match the types. `"throw"` rejects the document; `"report"` leaves the content out and tells `onReport`; `"ignore"` leaves it out without a report. See [Documents with errors](#documents-with-errors).                                    |
| `unknownMembers`   | `"error"` (default), `"leaveOut"`           | What happens to an element whose required property with `@xmlOpenGroup` is missing because the document has a member that the types do not know. `"leaveOut"` leaves the element out, and it is lost when the document is written again. See [Unknown members](#unknown-members). |

The options apply to the whole document. A library built on generated parsers
can choose its own defaults and let its users override them.

The options change what is read, not what is written. A build function writes
the namespaces of the types and the canonical values; only the prefixes can be
chosen, with its own [write options](#write-options). A
document read through an alias is therefore written in the namespace it was
read as, one that had `TRUE` in it is written with `true`, and an empty
element that was read as absent is not written.

### Namespace aliases

A vocabulary that changes its namespace between versions keeps its element
names, so a parser for one version can read the other:

```ts
const options = {
  namespaceAliases: {
    "http://earth.google.com/kml/2.1": "http://www.opengis.net/kml/2.2",
    "http://earth.google.com/kml/2.2": "http://www.opengis.net/kml/2.2",
  },
};
parseKml(`<kml xmlns="http://earth.google.com/kml/2.1">…</kml>`, adapter, options);
```

- An alias covers element names (the root's too), prefixed attribute names and
  the type named by `xsi:type`, wherever in the document the namespace is
  declared. The namespace of the types is still read as itself.
- The key `""` stands for names in no namespace, so
  `{ "": "http://www.opengis.net/kml/2.2" }` reads a document that declares no
  namespace at all. It does not cover attributes without a prefix, which are
  in no namespace whatever the default namespace is, nor a prefix that has no
  declaration.
- A value of `""` is not allowed: a namespace cannot be read as no namespace.
  The parse function throws a `TypeError`, not an `XmlDataError`, before it
  reads the document.
- Aliases are not chained: with `{ a: "b", b: "c" }`, a name in `a` is read as
  `b`, not as `c`.
- Raw `@xmlAny` content and `@xmlAnyAttribute` entries are kept as written,
  with the namespaces the document declared.

### Empty values

Templates and exporters leave elements empty: `<drawOrder/>` where the type
says `drawOrder?: number`. Empty text is never a number, a bigint, an `@xmlDecimal`, a
boolean or one of an enumeration's values, so by default it is an error
(`expected a number, got ""`). With `emptyScalars: "absent"` it is read as if
the element, attribute or text were not there:

```ts
parseKml(`<kml>…<drawOrder/><visibility> </visibility>…</kml>`, adapter, {
  emptyScalars: "absent",
}); // no drawOrder and no visibility in the result
```

- An optional element, attribute or `@xmlText` value is left out of the result.
- A required one is an error, `missing required value`, as when it is not
  there.
- In a repeated element, and in the items of an `@xmlList`, the empty
  occurrences are left out.
- An element that is read as an object is left out too, when its type has a
  required `@xmlText` number, boolean or enumeration and the element has no
  text and no child elements. It is still an error when it has an attribute
  that its type reads (any attribute, with `@xmlAnyAttribute`), since that
  would be lost: `<price currency="USD"/>`. Namespace declarations and `xsi:`
  attributes do not count. When the `@xmlText` is optional, the element is read
  as an object without it.
- Empty means no text, or only the white space XML Schema collapses: spaces,
  tabs and line breaks.
- Where at most one element is expected, empty ones are counted:
  `<drawOrder/><drawOrder>1</drawOrder>` is still an error.
- An element with `xsi:nil="true"` is still read as `null`.
- Strings are not affected (`<name/>` is `""`), nor are list values (an empty
  list is `[]`), nor an enumeration that has an empty value, such as
  `"" | "auto"`.

The rule is for the whole document, not for one property.

### Preferred elements

A union property that is not an array reads at most one element (see
[Unions of elements](#unions-of-elements)), so a document that has two of them
is an error. Real KML files have both `<altitudeMode>` and
`<gx:altitudeMode>`, for example. `preferElements` lists the elements to keep:

```ts
parseKml(xml, adapter, {
  preferElements: ["{http://www.opengis.net/kml/2.2}altitudeMode"],
});
```

- When exactly one of the elements found is listed, it is read. The others are
  left out: they are not read, so an invalid value in them is not an error, and
  they are not written back. [`onReport`](#reports) tells which.
- Otherwise it is still an error: when none of them is listed, when several
  are, or when a listed one occurs twice.
- A name is the one the type has, `{namespace-uri}name`, or `name` when it has
  no namespace. With `namespaceAliases`, an element in the old namespace is
  found by its name in the new one.
- It is an error too when the listed element is empty and is read as absent
  with `emptyScalars: "absent"`, so that the other value is not lost for
  nothing. An empty string is a value: a listed element whose text is a string
  or optional is kept when it is empty.
- Only unions are covered. An element that occurs twice where a property reads
  one is still an error.

List only elements whose alternatives can be lost. Where the elements of a
union are content, such as the geometries of a placemark, an error is better.

### Reports

A parse function leaves out what the types do not have, such as an unknown
element, without a signal. A program that reads a document, changes it and
writes it back then loses that content. With `onReport` it is told:

```ts
parseKml(xml, adapter, {
  onReport: ({ reason, path, name, message }) => {
    console.warn(`${path}: ${message}`); // /kml/Placemark/LookAt/roll: unknown element
  },
});
```

| `reason`                            | When                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| `unknownElement`                    | The type does not have the element there. It can be a known one in the wrong place. |
| `unknownAttribute`                  | The type does not have the attribute there.                                         |
| `unknownText`                       | The element has text and its type has none.                                         |
| `emptyValue`                        | An element or attribute was left out by [`emptyScalars: "absent"`](#empty-values).  |
| `invalid`, `tooMany`, `defaultUsed` | Only with [`errors: "report"`](#documents-with-errors).                             |
| `notPreferred`                      | An element was left out by [`preferElements`](#preferred-elements).                 |

**Later versions can add reasons**, so handle one that you do not know as well,
for example with the `default` of a `switch`.

- `path` is where the content is, as in an `XmlDataError`:
  `/kml/Placemark/@foo` for an attribute, and the element around it for text.
  Elements that are left out get an index when there are several with the same
  name: `/kml/Placemark/roll[1]`. An element in an array always has one. It
  counts the elements with the same name from 0, also in an array of different
  elements: after two `<a>`, the first `<n>` is `/r/n[0]`.
- `name` is the name as types have it, `{namespace-uri}name`, or `name` when it
  has no namespace. With a prefix that the document does not declare, it is the
  name as written, such as `gx:Track`, and the message says so. Text has none.
- There is one report for an unknown element, and none for what is in it.
- White space, comments, processing instructions, namespace declarations and
  `xsi:` attributes are not reported, and neither is what `@xmlAny` and
  `@xmlAnyAttribute` keep. The `xsi:type` of a nil element is an exception: it
  is [reported when it is lost](#attributes-of-nil-elements).
- An element with an `xsi:type` that its type does not read is read as its own
  type. That is not reported, but what only the other type has is.
- The reports are not in the order of the document, and the document can still
  be rejected after some of them. An error that the function throws stops the
  parser.

`onReport` does not change what is read, and does not keep the content. To read
an element that the types do not have as one that they do have, see
[Replacing elements](../adapter#replacing-elements).

### Documents with errors

One bad value rejects the whole document. With `errors: "report"`, a parse
function leaves out what it cannot read, reports it, and reads on:

```ts
parseOrder(xml, adapter, {
  errors: "report",
  onReport: ({ path, message }) => console.warn(`${path}: ${message}`),
});
```

What is returned always matches the types. For an `order` with a required `id`,
an optional `note` and `gift` (a boolean), and `item` elements with a required
`sku` and a required `count` that has `@default 1`:

| In the document                               | Result            | `reason`      |
| --------------------------------------------- | ----------------- | ------------- |
| `<gift>yes</gift>`                            | no `gift`         | `invalid`     |
| `<note>a</note><note>b</note>`                | `note: "a"`       | `tooMany`     |
| `<item><sku>x</sku></item>`                   | `count: 1`        | `defaultUsed` |
| `<item><sku>x</sku><count>two</count></item>` | `count: 1`        | `defaultUsed` |
| `<item><count>2</count></item>`               | no such `item`    | `invalid`     |
| `<order>` without `id`                        | an `XmlDataError` |               |

- **A value that cannot be read** is left out. A list of values, such as
  `1 two 3`, is left out as a whole, since a shorter list would be another value.
- **More elements than one:** the first that can be read is kept, with those of
  [`preferElements`](#preferred-elements) before the others.
- **A required attribute or element** that is missing or cannot be read gets the
  value of its [`@xmlDefault`](#defaults-for-damaged-documents) tag, or else of
  its `@default`. Without either, the object that needs it is left out. If that
  object is required too, so is the one around it, and at the root the document is
  rejected.
- **An optional value never gets a default,** so that you can see that it was
  not there. The `@default` of an `@xmlText` property is never used either: an
  optional element would become its default.
- **A `@default`** has to be JSON of the property's type, which is a simple one,
  such as `1`, `"a"` or `[1,2]`, as [`@xmlez/xsd-codegen`](../xsd-codegen) writes
  it. Others are ignored, and so is `@const`.
- **An element with an unknown `xsi:type`** is left out.
- XML that is not well-formed is still an `XmlParseError`.

In these reports, `path` is what was left out, and `error` is the `XmlDataError`
that there would be without the option. Its own path can be further inside:
`/order/item[0]/sku` for the `item` above. What is left out with an object has no
report of its own.

When you do not need the reports, use `errors: "ignore"`. It reads the same as
`"report"`, takes less time, needs no `onReport`, and does not call one that is
given:

```ts
parseOrder(xml, adapter, { errors: "ignore" });
```

The option needs `onReport`, so that nothing is lost unnoticed: without it, the
parse function throws a `TypeError`. The reports from inside an element come when
that element is kept, so most of them come late.

### Defaults for damaged documents

One missing element can take much with it. Here, `provider` is optional and its
`contact` is required, so a document without the contact loses the name too:

```xml
<service><provider><name>The city</name></provider></service>
```

`@xmlDefault` says what to fill in, as JSON of the property's type:

```ts
export interface Provider {
  readonly name: string;
  /** @xmlDefault {} */
  readonly contact: Contact;
}

export interface Contact {
  readonly phone?: string;
}
```

With `errors: "report"` or `"ignore"`, the provider is then
`{ name: "The city", contact: {} }`, and the report is `defaultUsed` for
`/service/provider/contact`. With `errors: "throw"`, the document is still
rejected.

The tag is for a required attribute, or a required property for one element, with
a simple type or one object type. The option
[`xmlDefaults`](../xsd-codegen#defaults-for-damaged-documents) of
`@xmlez/xsd-codegen` writes it in generated types.

- **An object that is there but cannot be read** is replaced as a whole, with what
  could be read in it.
- **Classes and kinds:** the default for a class is an instance of it, and an
  `@xmlKind` that is left out is filled in, at every depth. Each result has
  objects and arrays of its own.
- **An element that can be nil** can have `null` as its default, or, with an
  [`@xmlNil`](#attributes-of-nil-elements) type, an object with `"nil": true`. An
  element with `xsi:nil="true"` in the document is a value, and is not replaced.
- **A default has to fit the type,** or the generator says where it does not. An
  integer in an object has to be a safe one, since JSON would round it; a `bigint`
  on its own keeps every digit.
- **Write an `@` as `\u0040`, and a backtick as `\u0060`:** a comment can end the
  tag at either.

**A default that fits the type can still be invalid by the schema,** and it is
written with the document. Tags for JSON Schema, such as `@minItems 1`, are not
checked: `{ "phones": [] }` fits a type whose `phones` needs at least one.

`@default` is another thing: the value that the schema declares, which is in the
JSON Schema too. When a property has both, the parser uses `@xmlDefault`.

### Unknown members

Some schemas have places for the elements of others: a required reference to an
abstract element, which every vendor can add a member to. The types know the
members of the schemas they were made from, so a document with another one is
rejected, although it is valid:

```xml
<feature xmlns="urn:feature">
  <name>Runway</name>
  <extension><v:vendorExtension xmlns:v="urn:vendor" /></extension>
</feature>
```

```ts
export interface Extension {
  /** @xmlOpenGroup */
  readonly abstractExtension: EventExtension | OtherExtension;
}
```

The tag `@xmlOpenGroup` marks such a property;
[`@xmlez/xsd-codegen`](../xsd-codegen#open-groups) writes it with `openGroups`.
With `unknownMembers: "leaveOut"`, the element around the unknown member is left
out, and [`onReport`](#reports) tells of each unknown element:

```ts
const feature = parseFeature(xml, adapter, {
  unknownMembers: "leaveOut",
  onReport: ({ path, message }) => console.warn(`${path}: ${message}`),
});
// { name: "Runway" }
// /feature/extension[0]/vendorExtension: unknown element
```

**What is left out is lost when the document is written again**, with everything
else in that element. Where the element around the member is required too, the
one around that is left out, up to the nearest that is optional or in a list.

It is still an error when:

- the element is empty, such as `<extension/>`;
- it has an unknown element in no namespace, or in a namespace that the
  generated module has names in, also beside a foreign one: that is a misspelled
  or misplaced element rather than an extension. Namespaces are compared after
  [`namespaceAliases`](#namespace-aliases);
- a known member is there and is not valid;
- something else in the elements to leave out is not valid, such as an attribute;
- nothing around the member is optional or in a list.

The option changes nothing for a property without the tag, or in a type with
`@xmlAny`, which keeps the unknown element.

[`errors: "report"`](#documents-with-errors) leaves out the element around an
unknown member by itself. Together with `unknownMembers: "leaveOut"`, the result
is the same, but the reports tell a valid extension from an error:

| In the document                               | `errors: "report"`                | With `unknownMembers: "leaveOut"` too                    |
| --------------------------------------------- | --------------------------------- | -------------------------------------------------------- |
| `<extension><v:vendorExtension/></extension>` | `invalid` `/feature/extension[0]` | `unknownElement` `/feature/extension[0]/vendorExtension` |
| `<extension/>`                                | `invalid` `/feature/extension[0]` | `invalid` `/feature/extension[0]`                        |

- **Another error in the same element** has a report of its own, such as a wrong
  attribute beside the unknown member.
- **Where one element is allowed and there are more,** one with only an unknown
  member does not count when it comes before the one that is read: the next is
  read, and neither is `tooMany`. After it, it is `tooMany` like any other.
- **A property with an `@xmlDefault` or a `@default`** still gets it, with the
  reason `defaultUsed` after the `unknownElement`.

With `errors: "ignore"`, which has no reports, the same is read with and without
the option. Only the error of a document that is rejected can be another one.

## Write options

A build function writes the prefixes of the `@xmlNamespace` tags. Its optional
third argument, [`XmlWriteOptions`](../adapter#write-options), chooses others.
Some programs look elements up by their literal tag name and find nothing in
`<kml:Placemark>`, for example:

```ts
buildKml(kml, adapter, { prefixes: { "http://www.opengis.net/kml/2.2": "" } });
// <kml xmlns="http://www.opengis.net/kml/2.2" xmlns:kml="http://www.opengis.net/kml/2.2" …>
//   <Placemark><gx:Track>…
```

`prefixes` has the prefix to write for a namespace, by its URI; `""` makes it the
default namespace. A namespace that is not listed keeps its prefix, and one that
the module does not have is ignored, so the same options can be used with several
generated modules. The document means the same with any prefixes.

- The declarations of the tags' prefixes stay beside the new one, since text can
  contain a prefix, as a qualified name does. With another prefix than `""`, one
  is left out when its prefix is now used for something else.
- With `""`, an element in no namespace is written with `xmlns=""`, and one in
  the namespace declares it again below that.
- With `""`, two names keep a prefix: an attribute with an `@xmlNamespace`, which
  a default namespace does not cover, and an element whose `xsi:type` names a type
  in no namespace.
- Raw `@xmlAny` content keeps its names. It gets `xmlns=""` where it needs that,
  which is then part of the value when the document is read again. Kept
  attributes keep their names too, but with `""` a kept `xmlns` for another
  namespace is not written.
- In raw content and kept attributes only names are looked at, not values: an
  `xsi:type="Foo"` without a prefix there means a type in the default namespace,
  and so in the one that `""` is for.
- The build function throws a `TypeError` before it writes anything when a prefix
  is not a valid name, when two namespaces would have the same one, or when
  `xsi` would get another prefix. The prefixes that stay beside a `""` count:
  with tags `a` and `b`, `{ "urn:a": "b", "urn:b": "a" }` is valid, and
  `{ "urn:a": "", "urn:b": "a" }` is not.

## Tags

| Tag                        | On                                | Meaning                                                                                                                                                                                                                                                                                                             |
| -------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@xmlRoot [name]`          | interface / type alias / class    | Generates `parse<Type>` and `build<Type>`. The element name defaults to the type name.                                                                                                                                                                                                                              |
| `@xmlAttribute [name]`     | property                          | An attribute. Scalar values, or an array of them as a space-separated list.                                                                                                                                                                                                                                         |
| `@xmlElement [name]`       | property                          | A child element; on an array, a repeated element. This is the default for untagged properties.                                                                                                                                                                                                                      |
| `@xmlText`                 | property                          | The element's text content: a scalar value or a space-separated list. At most one per type.                                                                                                                                                                                                                         |
| `@xmlTokens`               | array property                    | A child element whose text is a space-separated list: `<points>1 2 3</points>` for `points: number[]`.                                                                                                                                                                                                              |
| `@xmlInteger`              | property                          | On a `number`, an array of them, or `number` with string literals: an integer that `number` would change is an error. See [Integers](#integers).                                                                                                                                                                    |
| `@xmlDecimal`              | property                          | On a `string` or an array of them: the text has to be a decimal, and keeps its digits. The builder does not check the string. See [Decimals](#decimals).                                                                                                                                                            |
| `@xmlOpenGroup`            | property                          | On a required property for one element, which other schemas can add members to: lets the read option `unknownMembers` leave out the type around an unknown one. Otherwise it changes nothing. See [Unknown members](#unknown-members).                                                                              |
| `@xmlDefault json`         | property                          | On a required property for an attribute or one element: the value that `errors: "report"` and `"ignore"` fill in when it is missing or cannot be read. See [Defaults for damaged documents](#defaults-for-damaged-documents).                                                                                       |
| `@xmlList [wrapper]`       | array property                    | A wrapper element containing one element per item: `<authors><author/>…</authors>`. Defaults to the property name.                                                                                                                                                                                                  |
| `@xmlItem [name]`          | array property                    | With `@xmlList`: the item element name. Defaults to `item`.                                                                                                                                                                                                                                                         |
| `@xmlIgnore`               | property                          | Not read or written.                                                                                                                                                                                                                                                                                                |
| `@xmlNamespace uri prefix` | type / property                   | Puts element names (or, on an attribute, its name) in namespace `uri`: matched by URI whatever prefix the document uses, and written with `prefix`. See [Namespaces](#namespaces).                                                                                                                                  |
| `@xmlKind [name]`          | property                          | A string literal that tells union members apart (see below). It names the member's element too, unless the tag gives the `name`.                                                                                                                                                                                    |
| `@xmlType [uri prefix]`    | property                          | A string literal naming the type for `xsi:type`, used to tell union members apart (see below). Without a namespace, the declaring type's.                                                                                                                                                                           |
| `@xmlNil`                  | property                          | Marks a union member that stands for an element with `xsi:nil="true"`: the property has the type `true` (see [Several members for one element](#several-members-for-one-element) and [Attributes of nil elements](#attributes-of-nil-elements)).                                                                    |
| `@xmlAny`                  | `XmlNode[]` property              | Child nodes (elements and text) that no other property reads, kept as adapter nodes. Beside elements that other properties read, whitespace-only text is formatting and is left out. An element gets the namespace declarations its names need (see [Raw content and declarations](#raw-content-and-declarations)). |
| `@xmlAnyAttribute`         | `Record<string, string>` property | Attributes that no other property reads, including namespace declarations. Written after the declared ones.                                                                                                                                                                                                         |

Names default to the property name. A name is any XML name, with letters
outside ASCII too (`@xmlElement straße`), and at most one prefix. Optional properties (`?`) may be absent
from the XML; required ones produce an error when missing.

Supported property types are `string`, `number`, `bigint`, `boolean`, string literal
unions (validated on parse), `number` or `bigint` unioned with string literals (such as
`number | "unbounded"`), exported named interfaces or type aliases (nested
elements; an alias may be an intersection such as `Base & { … }`), and arrays
of these. Booleans parse `true`/`false`/`1`/`0`, with or without white space
(spaces, tabs and line breaks) around the value; the
[`booleans` read option](#read-options) allows other capitalisations. An element's type may also
allow `null` (see [Nil elements](#nil-elements-xsi-nil)).

### Numbers

Numbers are read and written in the forms of XML Schema, which differ from those
of JavaScript:

| `number`                | In the document          |
| ----------------------- | ------------------------ |
| `Infinity`, `-Infinity` | `INF`, `-INF`            |
| `NaN`                   | `NaN`                    |
| `1e-7`                  | `0.0000001`              |
| `1e21`                  | `1000000000000000000000` |

- `Infinity` and `0x10` in a document are errors: `expected a number`.
- Numbers with an exponent, such as `1.5e3`, are read. They are written without
  one, since an `xs:decimal` cannot have it.
- `INF` and `NaN` are errors for a property with [`@xmlInteger`](#integers).
- A `number` that comes from a document can be `NaN` or infinite. JSON has
  neither: `JSON.stringify` writes `null` for them.

### Integers

A `number` holds every integer up to 9007199254740991 (2^53 − 1), but only some
of the larger ones. `9007199254740993` becomes `9007199254740992`, which is a
problem for an identifier. Use `bigint`, or tag the `number` with
`@xmlInteger`:

```ts
export interface Order {
  /** @xmlAttribute */
  id: bigint; // id="9007199254740993" is 9007199254740993n
  /** @xmlInteger */
  customer: number; // <customer>9007199254740993</customer> is an error
  weight: number; // rounded to the nearest number
}
```

- `bigint` accepts integers only (`-12`, `+5`, with white space around them),
  of any size. `JSON.stringify` throws on a `bigint`.
- With `@xmlInteger`, an integer that `number` would change is an error:
  `/order/customer: 9007199254740993 cannot be read exactly as a number`. The
  read option `inexactIntegers: "round"` reads the nearest number instead. An
  integer too large for any `number` is an error with either.
- Large integers that `number` holds exactly are read, and written with all
  their digits: `1000000000000000000000`, not `1e+21`.
- The tag checks nothing else: `1.5` is still read.
- Without the tag, a `number` is always rounded, as is normal for decimals and
  for `xs:double`.

Both use `BigInt`, so the generated code needs ES2020.

### Decimals

JavaScript has no decimal type, and a `number` rounds:
`1234567890.123456789` becomes `1234567890.1234567`, and `1.50` becomes `1.5`.
Where the digits matter, as for amounts of money, use a `string` with
`@xmlDecimal`:

```ts
export interface Order {
  /** @xmlDecimal */
  amount: string; // <amount>1.50</amount> is "1.50"
}
```

- The text has to be a decimal, such as `-12`, `+1.50` or `.5`. Others, such as
  `1e3`, `INF` or an empty text, are errors:
  `/order/amount: expected a decimal, got "1e3"`.
- The value is the text as it is written, without white space around it. A
  library for decimals can read it.
- The builder writes the string as it is, and does not check it. A value such as
  `"1e3"` is written without an error, and is then rejected when it is read.

### Unions of elements

A property typed as a union of interfaces reads whichever of their elements
appear, and an array of such a union keeps them in document order. Each member
marks its element name with an `@xmlKind` string literal property; the members
must use the same property, with distinct values:

```ts
import type { XmlNode } from "@xmlez/adapter";

export interface Para {
  /** @xmlKind */
  kind: "p";
  /** @xmlAny */
  content: XmlNode[];
}

export interface Heading {
  /** @xmlKind */
  kind: "h";
  /** @xmlAttribute */
  level: number | "auto";
  /** @xmlText */
  text: string;
}

/** @xmlRoot doc */
export interface Doc {
  blocks: (Para | Heading)[]; // <doc><h level="1">…</h><p>…</p><p>…</p></doc>
}
```

A non-array union property reads at most one of the members' elements. More
than one is an error that lists them (`expected at most one of <p>, <h>, found
2`); those that share a local name are listed with their namespace, as
`<{namespace-uri}name>`.

The kind is also the element's name, unless the tag names the element. Do that
when two members' elements have the same local name in different namespaces,
so that each has its own kind:

```ts
/** @xmlNamespace http://www.opengis.net/kml/2.2 kml */
export interface AltitudeMode {
  /** @xmlKind */
  kind: "altitudeMode"; // <kml:altitudeMode>
  /** @xmlText */
  value: "clampToGround" | "relativeToGround" | "absolute";
}

/** @xmlNamespace http://www.google.com/kml/ext/2.2 gx */
export interface GxAltitudeMode {
  /** @xmlKind altitudeMode */
  kind: "gx:altitudeMode"; // <gx:altitudeMode>
  /** @xmlText */
  value: "clampToSeaFloor" | "relativeToSeaFloor";
}
```

With a name on the tag, the literal can be any string. Two members of a union
with the same kind, or with the same element name in the same namespace, are
reported as a diagnostic, unless they are
[members for one element](#several-members-for-one-element).

### Unions chosen by `xsi:type`

When an element's type is named in the document with `xsi:type`, give each
member type an `@xmlType` property instead of `@xmlKind`. The element name
comes from the property; `xsi:type` picks the member. The member whose
`@xmlType` property is optional is read when there is no `xsi:type`:

```ts
/** @xmlNamespace urn:s s */
export interface Shape {
  /** @xmlType */
  xsiType?: "Shape";
  /** @xmlAttribute */
  id?: string;
}

/** @xmlNamespace urn:s s */
export interface Circle {
  /** @xmlType */
  xsiType: "Circle";
  radius: number;
}

/**
 * @xmlRoot drawing
 * @xmlNamespace urn:s s
 */
export interface Drawing {
  shape: (Shape | Circle)[]; // <s:shape/>, <s:shape xsi:type="s:Circle">…
}
```

`xsi:type` values are matched by namespace, whatever prefix the document
uses. An unknown type, or a missing one when no member is optional, is an
error. When building, `xsi:type` is written whenever the property is set, and
`xmlns:xsi` is declared on the root. Like `xmlns` declarations, `xsi:type`
also appears in an `@xmlAnyAttribute` property of the member.

### Several members for one element

In a union of elements, one element can have several members with the same
`@xmlKind`. An `@xmlType` property on each tells them apart by `xsi:type`; at
most one is optional, and is read when there is no `xsi:type`. One more member
can stand for the element with `xsi:nil="true"`. It has an `@xmlNil` property
of type `true`:

```ts
export interface Price {
  /** @xmlKind */
  kind: "price";
  /** @xmlType */
  xsiType?: "Price";
  /** @xmlText */
  value: number;
}

export interface Discount {
  /** @xmlKind */
  kind: "price";
  /** @xmlType */
  xsiType: "Discount";
  /** @xmlAttribute */
  percent: number;
  /** @xmlText */
  value: number;
}

export interface NoPrice {
  /** @xmlKind */
  kind: "price";
  /** @xmlNil */
  nil: true;
}

/** @xmlRoot offer */
export interface Offer {
  // <price>5</price>, <price xsi:type="Discount" percent="10">4</price>, <price xsi:nil="true"/>
  items: (Price | Discount | NoPrice | Note)[];
}
```

`xsi:nil` is looked at first, so the `xsi:type` of a nil element is not read,
and does not have to be a known one. Check for a nil member with `in`, since
the others do not have the property:

```ts
for (const item of offer.items) {
  if (item.kind !== "price") continue;
  if ("nil" in item) console.log("no price");
  else if (item.xsiType === "Discount") console.log(item.value, item.percent);
  else console.log(item.value);
}
```

When every member of a union has both an `@xmlKind` and an `@xmlType`, the
kind names the elements, and not the property.

### Nil elements (`xsi:nil`)

An element whose type allows `null` can be nil. `<note xsi:nil="true"/>` reads
as `null`, and `null` is written as an empty element with `xsi:nil="true"`
(`xmlns:xsi` is declared on the root):

```ts
/** @xmlRoot order */
export interface Order {
  note: string | null; // <note xsi:nil="true"/> or <note>…</note>
  stamp?: Stamp | null; // absent, nil, or a Stamp
  /** @xmlElement line */
  lines: (string | null)[]; // each <line> can be nil
}
```

`xsi:nil` is matched by namespace, and `true` and `1` both mean nil. With
`null`, a nil element's other attributes are not kept (see
[Attributes of nil elements](#attributes-of-nil-elements)). On an array, write the `null` in the
item type: every element of a repeated element is nil on its own. `null` works
for elements of any value type, including `@xmlTokens` lists and unions chosen
by `xsi:type`; attributes, text, `@xmlList` wrappers and `@xmlKind` unions have
no single element to carry `xsi:nil`, so `null` there is an error. In an
`@xmlKind` union, a member with [`@xmlNil`](#several-members-for-one-element)
stands for a nil element. Where the
type does not allow `null`, `xsi:nil` is ignored and the element is read as
usual. This needs `strictNullChecks` (part of `strict`), without which
TypeScript drops `null` from types.

#### Attributes of nil elements

To keep the attributes of a nil element, give it a type of its own in place of
`null`, with an `@xmlNil` property of type `true`. It needs no `@xmlKind` in a
union with the type of the element, or with several types that `@xmlType` tells
apart:

```ts
export interface Depth {
  /** @xmlAttribute */
  uom?: string;
  /** @xmlText */
  value: number;
}

export interface DepthNil {
  /** @xmlNil */
  nil: true;
  /** @xmlAttribute */
  nilReason?: string;
}

/** @xmlRoot well */
export interface Well {
  depth: Depth | DepthNil; // <depth uom="M">5</depth> or <depth xsi:nil="true" nilReason="unknown"/>
}
```

Tell them apart with `"nil" in well.depth`. Such a union cannot have `null` too,
has one nil member, and only that member can have its `@xmlNil` property. The
`xsi:type` of a nil element does not choose a type, and is not written back,
with `null` as with a nil type. [`onReport`](#reports) is told of it, with the
reason `unknownAttribute`, also when it names the declared type of the element:
the types do not say which one that is, so the parser cannot tell.

An `@xmlAnyAttribute` property of the nil type does keep the `xsi:type`, with
the other attributes that no property reads. It does not get `xsi:nil`, which
the `@xmlNil` property stands for. There is no report then, and none when the
nil type has the `xsi:type` as an ordinary `@xmlAttribute`, or an `@xmlType`
property that names the same type.

### List values

XSD list types such as `"1 2.5 3"` read as arrays. Arrays of attributes and
text are always such lists; on an element, an array means a repeated element,
so mark a list value with `@xmlTokens`:

```ts
/** @xmlRoot path */
export interface Path {
  /** @xmlAttribute */
  corners?: ("tl" | "br")[]; // corners="tl br"
  /** @xmlTokens */
  points: number[]; // <points>1 2.5 3</points>
}
```

Items are split on whitespace and each is read like a scalar value, so
`<points>1 x</points>` fails with `/path/points[1]: expected a number, got "x"`.
Lists are written separated by single spaces.

### Mixed content

Add `string` to an array union to read text and elements together, in
document order, as in HTML-like content:

```ts
export interface Bold {
  /** @xmlKind */
  kind: "b";
  /** @xmlText */
  text: string;
}

/** @xmlRoot p */
export interface Para {
  content?: (string | Bold)[]; // <p>Hello <b>bold</b>!</p> → ["Hello ", { kind: "b", text: "bold" }, "!"]
}
```

A type reads its text either with `@xmlText` or with such a union, not both.

### Classes

Exported classes work like interfaces, and readers return instances: they
call the constructor with an object of the fields, so give each class a
constructor that takes one. Methods and accessors are not read or written,
and abstract classes cannot be read.

```ts
/** @xmlRoot item */
export class Item {
  /** @xmlAttribute */
  declare readonly id: string;
  declare readonly label?: string;

  constructor(init: Omit<Item, "describe">) {
    Object.assign(this, init);
  }

  describe(): string {
    return this.label ?? this.id;
  }
}
```

`parseItem(xml, adapter)` returns an `Item`, so `describe()` works on the
result. A model file that declares classes is imported as a value, not just
as types.

### Inheritance

A type that extends another (with `extends` or an intersection) reads and
writes the inherited attributes and elements first, the most distant
ancestor's first, then its own, as an XSD extension puts its base type's
content first.

When a type declares a property that it inherits too, the last declaration
counts: its tags, its namespace, its comment and its place among the others. In
an intersection, `Base & { … }`, that is the declaration in the last of its
types that has the property. The property has to have a type that both allow.

## Namespaces

`@xmlNamespace uri prefix` on a type puts its root element and the elements
it declares in that namespace. On a property, it sets the namespace of that
element (or list); a bare `@xmlNamespace` on a property puts the element in no
namespace.

```ts
/**
 * @xmlRoot feed
 * @xmlNamespace http://www.w3.org/2005/Atom atom
 */
export interface Feed {
  title: string; // <atom:title>
  /** @xmlNamespace urn:example:ext ext */
  rating?: number; // <ext:rating>
  /** @xmlNamespace */
  legacy?: string; // <legacy>, in no namespace
}
```

- An element's namespace comes from the type that **declares** the property.
  An inherited property keeps its base type's namespace: a base type without
  `@xmlNamespace` has unqualified children even under a namespaced root,
  as with XSD's `elementFormDefault="unqualified"`.
- A union member's element uses the member type's `@xmlNamespace`, or the
  property's namespace when the member type has none.
- Every prefix in use is declared on the root element when building
  ([write options](#write-options) can choose others). A
  prefix must mean the same namespace everywhere.
- Attributes are in no namespace, whatever their element's, unless the
  property has its own `@xmlNamespace uri prefix`. Such an attribute is matched
  by URI whatever prefix the document uses, and written with `prefix`:

  ```ts
  /**
   * @xmlAttribute href
   * @xmlNamespace http://www.w3.org/1999/xlink xlink
   */
  href: string; // xlink:href="…", or x:href="…" with xmlns:x for xlink
  ```

  `xml:lang` and other `xml:` attributes can be named directly, since that
  prefix is fixed.

### Raw content and declarations

An element kept in an `@xmlAny` property carries the namespace declarations
its names need. When a prefix of the element, of one of its attributes or of
a descendant is declared further up in the document, the parser copies that
declaration onto the element. The same goes for the default namespace of
names without a prefix:

```ts
parseEnvelope(`<envelope xmlns:my="urn:my"><data><my:foo>1</my:foo></data></envelope>`, adapter);
// data.content: [{ "my:foo": [{ "#text": "1" }], ":@": { "@_xmlns:my": "urn:my" } }]
```

The builder writes the element as it is, so it stays valid wherever its
property is written: `<my:foo xmlns:my="urn:my">1</my:foo>`. An element that
declares its own prefixes is kept unchanged.

Only names are looked at. A prefix that appears only in a value, such as
`xsi:type="my:Foo"` or a qualified name in text, does not get its declaration
copied.

An `@xmlAnyAttribute` property keeps the declarations made on its own element
and writes them back, next to the ones the builder declares on the root. A
value that is parsed again after building therefore holds the builder's
declarations too. This happens once: further round trips change nothing.

When the prefix of a kept attribute is declared further up in the document, the
property gets that declaration as well, unless an element above keeps it or the
builder makes the same one:

```ts
// <list> does not keep its attributes, and <item> does.
parseList(`<list xmlns:o="urn:o"><item o:k="1"/></list>`, adapter);
// item.other: { "xmlns:o": "urn:o", "o:k": "1" }
```

So a value that is moved out of its document can miss a declaration that an
element above it kept. Add it to the value in that case.

A document can use a prefix of the builder for another namespace. Kept
attributes keep their names and their namespaces, and the builder's names keep
theirs:

- When no kept attribute uses the document's declaration, on that element or
  below, the builder's declaration replaces it. A document read through a
  [namespace alias](#namespace-aliases) is written in the namespace of the types.
- When one does, the builder's names take another prefix there: one that the
  document has for the namespace, or else a new one, such as `a1` for `a`.
- An element in no namespace is written with `xmlns=""` inside a namespaced
  element where a kept default declaration would apply to it.

## Diagnostics

Unsupported or contradictory annotations are reported with their location, and
no code is written:

```text
$ npx xml-docs src/event.ts --out src/event.xml.ts
src/event.ts:3:3 - error: Type 'Date' must be declared in a source file of the program
Found 1 error.
```

## CLI

```text
xml-docs [options] [files...]

  -o, --out <file>              Generated module to write (required)
  -p, --project <tsconfig>      Use this tsconfig's compiler options; with no
                                files, scan all of its files
      --adapter-module <name>   Module providing adapter types (XmlReadOptions
                                and XmlWriteOptions among them), helpers and
                                XmlDataError
                                (default: @xmlez/adapter)
      --import-extension <ext>  Extension for imports of annotated files:
                                .js, .ts or none (default: .js)
      --check                   Exit with 1 if the output is out of date
                                instead of writing it
  -h, --help                    Show this help
  -v, --version                 Show the version
```

Exit codes: `0` success, `1` annotation errors or out-of-date output, `2` usage
error. Use `--check` in CI to make sure generated files are committed up to date.

Relative paths are resolved against the working directory. Note that
`npx`/`npm exec` and npm scripts run from the package root, not from the
directory you are in.

## API

```ts
import { generate, generateFromProgram, runCli } from "@xmlez/xml-docs";

const { code, diagnostics } = generate({
  files: ["src/book.ts"],
  outFile: "src/book.xml.ts",
  // project: "tsconfig.json",
});
```

- `generate(options)` starts a TypeScript API process, generates, and closes it.
  Pass `files`, `project` (a tsconfig.json), or both.
- `generateFromProgram(program, options)` reuses a `Program` from `typescript/sync`.
- `runCli(args, io)` runs the command line and resolves to its exit code.

Both generators return `{ code, diagnostics }`. When there are diagnostics,
`code` is empty.

### Reading the model

`extractModel(program, { files? })` and `extractModelFromFiles({ files,
project })` return `{ model, diagnostics }` without generating code. The
`DocumentModel` describes every exported interface, class and object type in
the files, not only those reachable from an `@xmlRoot`:

- `types`: each type's fields (attributes, elements, text, unions …) with its
  namespace, `base` (the type it extends), `isClass`, `doc` (its JSDoc text)
  and `annotations`;
- `aliases`: exported aliases of scalar types, such as
  `type Format = "hardcover" | "paperback"`; string literals keep the order
  they are written in;
- `roots`: the `@xmlRoot` names, by type.

A field records the type that declares it (`declaredBy`), the alias its type
refers to (`alias`), its `doc` and its `annotations`. `annotations` keeps the
JSDoc tags that do not start with `xml`, as `{ name, text }`, for tools built
on xml-docs: [`@xmlez/xsd`](../xsd) reads its `@xsd*` tags from them.

## Limitations

- Start the comment of each annotated type and member on a new line. TypeScript
  does not attach a comment that starts after other code on its line, as in
  `{ /** @xmlAttribute */ id: string }`. An `@xml*` tag in one is an error:
  `@xmlAttribute is ignored: start its comment on a new line`.
- An element without a namespace matches its name literally, so a prefixed
  name such as `p:item` is a plain name there; an element in a namespace cannot
  have a prefixed name. Attributes without `@xmlNamespace` are matched by name
  as written.
- Generic types, abstract classes and anonymous object types are not
  supported. Unions must be string literals, `number` or `bigint` with string literals, or
  object types (interfaces, classes or intersections) with `@xmlKind`, optionally with `string` in an array, or
  object types with `@xmlType`.

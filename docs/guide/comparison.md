# Why xmlez

There are good XML libraries for JavaScript already. This page says what
xmlez adds to them, how it compares with the usual ways of reading XML in
TypeScript, and when something else is the better choice.

## The idea in one paragraph

In xmlez, **annotated TypeScript types are the single description of a
document**. A parser and a builder are generated from them, an XML Schema
can be written from them, and a JSON Schema can be generated from them. Going
the other way, the types themselves can be generated from an XML Schema. So
one description serves the compiler, the XML reader and writer, and both
schema languages, and it is one you can read and edit: ordinary interfaces
with JSDoc tags.

```text
            xsd-codegen                    xml-docs
  XSD  ───────────────────▶  annotated  ───────────────▶  parseX / buildX
       ◀───────────────────  TypeScript ───────────────▶  JSON Schema
          xsd (generateXsd)    types      ts-json-schema-generator
```

## Compared with other approaches

| Approach                                  | You get                                                  | What is left to you                                                                 |
| ----------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| An XML parser alone                       | A tree or a loosely shaped object                        | Types, conversions, required values, namespaces, arrays of one, and writing it back |
| A parser plus a schema validator like Zod | Checked, typed objects                                   | A second description to keep in step with the XML, namespaces, order, building XML  |
| Decorators on classes                     | Typed reading and writing                                | Classes only, a mapping library at run time, usually no schema in or out            |
| Another generator for XSD                 | Types, and with some also reading, validation or writing | Depends on the tool (see [below](#other-generators-for-xsd))                        |
| **xmlez**                                 | Types, parser, builder, XSD and JSON Schema              | Checking XSD facets at run time (see [below](#when-to-use-something-else))          |

### An XML parser alone

Parsers such as fast-xml-parser, or the browser's `DOMParser`, turn text into
a tree. xmlez does not replace them: it **uses** them, through an
[adapter](/guide/adapters). What it adds is everything between the tree and
your types:

- Text becomes `number`, `boolean` or a checked string literal union, and a
  wrong value is an [`XmlDataError`](/packages/adapter#errors) with the path
  to it, such as `/book/year: expected a number, got "soon"`.
- A repeated element is always an array, even when the document has one.
  Object-shaped parser output usually gives one object for one element and an
  array for two, which every reader then has to handle.
- Elements are matched by **namespace**, whatever prefix a document uses.
- Order is kept where it matters: repeated choices and mixed content are
  arrays in document order.
- The same types write the document back, with `buildX`.

### A parser plus a schema validator

Validating a parser's output with Zod, Valibot or a JSON Schema validator
gives typed, checked objects, and is a reasonable choice for a small format.
The schema you write, though, describes the parser's object shape, not the
XML: attribute prefixes, text keys and the one-or-many problem all show up
in it, and namespaces and element order are usually lost before validation
starts. Writing XML back needs a second mapping. With xmlez you describe the
document once, as the interface you wanted anyway, and can still generate a
[JSON Schema](/guide/json-schema) from it to validate values after parsing. Zod
[can read that schema](/guide/json-schema#validate-with-zod) too.

### Decorators on classes

Decorator-based mappers describe XML on class properties and read the
description at run time. xmlez reads JSDoc tags at build time instead, so:

- interfaces and type aliases work, not only classes (classes
  [work too](/packages/xml-docs#classes));
- there is no reflection, no compiler setting or build step for decorators, and
  no mapping library at run time: the generated module is plain TypeScript that
  imports only `@xmlez/adapter`;
- mistakes in the description are reported when generating, with file and
  line, instead of when a document is read.

### Other generators for XSD

Some tools only write TypeScript declarations for an XML Schema. Declarations
alone do not read XML: something still has to turn a document into those
shapes. Others read XML too, and some of them write it:

| Library                                                                | From the schema you get                 | Reads | Writes | Checks facets when reading |
| ---------------------------------------------------------------------- | --------------------------------------- | ----- | ------ | -------------------------- |
| [xsd-to-zod](https://github.com/PaulDebus/xsd-to-zod)                  | Zod schemas and types                   | Yes   | Yes    | Yes                        |
| [xml-poto](https://github.com/CeriosTesting/xml-poto)                  | Classes with decorators                 | Yes   | Yes    | Yes                        |
| [xenever](https://jacobley.github.io/leyman/packages/xenever/)         | A schema in TypeScript, and types       | Yes   | No     | Yes                        |
| [ts-xsd](https://github.com/abapify/adt-cli/tree/main/packages/ts-xsd) | Types, and the schema as an object      | Yes   | Yes    | No                         |
| **xmlez**                                                              | Annotated types, a parser and a builder | Yes   | Yes    | Enumerations only          |

This is from December 2026, with xsd-to-zod 1.0.1, xml-poto 2.7.0, xenever
0.8.2, ts-xsd 0.4.220 and xmlez 0.20.0, and small schemas and documents of our
own. They all develop quickly, so check their documentation as well.

Speed and size, for the GPX 1.1 schema:

| Library                              | Reading | Writing | Code for reading, in a browser |
| ------------------------------------ | ------- | ------- | ------------------------------ |
| **xmlez** with sax                   | 45 ms   | 74 ms   | 5 kB, with the `DOMParser`     |
| **xmlez** with fast-xml-parser       | 108 ms  | 115 ms  | 5 kB, with the `DOMParser`     |
| xml-poto                             | 147 ms  | 123 ms  | 40 kB                          |
| xenever                              | 155 ms  | -       | 31 kB                          |
| ts-xsd                               | 288 ms  | 209 ms  | Fails: it imports `node:fs`    |
| xsd-to-zod                           | 309 ms  | 129 ms  | 150 kB                         |
| fast-xml-parser alone, without types | 80 ms   | 35 ms   | 22 kB                          |

The times are for a track of 1.1 MB in Node.js 24, on one computer. They change
from run to run, so differences of less than about 15% say nothing. The sizes are
minified, with gzip. For xmlez they are without an XML parser, since a browser has
one, and the others bring their own. We made this comparison ourselves: the script
is [in the repository](https://github.com/jjwtay/xmlez/tree/main/.agents/skills/compare-libraries).

**What xmlez does differently:**

- **The types are the source.** They are ordinary interfaces, which you can
  edit or write without any schema, and
  [`generateXsd`](/guide/typescript-to-xsd) writes a schema from them. This is
  tested as a round trip on published schemas: KML, GPX, Maven POM, Sitemaps
  and XML Signature.
- **There is no library that interprets a schema at run time.** The parser and
  the builder are plain functions for your types, and import only
  `@xmlez/adapter`. You choose the XML parser, and in a browser that can be the
  `DOMParser` that is already there, which keeps bundles small.
- **A DTD can be the start too.** [`@xmlez/dtd`](/packages/dtd) converts it to an XML
  Schema, for older formats that have no other description.
- **Mixed content keeps its order** when it is read and written, as an array of
  text and elements. Of the others, xenever keeps the order when it reads.

**What others do better:**

- **Validation.** xenever also reports elements in the wrong order, and
  xsd-to-zod, xml-poto and xenever check patterns and ranges. xsd-to-zod can
  also validate a document with libxml2.
- **Order in repeated sequences.** For a sequence that repeats as a whole, or an
  element with more than one place in a sequence, xsd-codegen by default warns
  that the order is not kept, and the document that is written can be invalid. The
  option [`ordered`](/packages/xsd-codegen#ordered-types) keeps it for the types
  that you name, in one array. xsd-to-zod keeps the order without an option, when
  you write the object that it read. The order is not in the
  object itself, so adding or removing items can lose it, and so does copying the
  object that holds them, such as with `structuredClone` or a spread.
- **Long integers and decimals.** xsd-to-zod and xenever can read them exactly
  with what they generate from a schema. By default, types from xsd-codegen use `number`: an
  integer that it cannot hold exactly is an error, and a decimal is rounded. In
  types that you write yourself, [`bigint`](/packages/xml-docs#integers) and
  [`@xmlDecimal`](/packages/xml-docs#decimals) read them exactly, and
  [`--numbers exact`](/packages/xsd-codegen#exact-numbers) generates such types
  from a schema.

In languages with mature data binding, such as JAXB for Java or xsdata for
Python, starting from a schema is the familiar workflow, and xmlez brings it to
TypeScript.

## When to use something else

- **You need to validate documents against an XSD.** Generated parsers check
  what TypeScript types can say: required values, numbers, booleans and
  enumerations. Patterns, ranges and lengths become JSON Schema tags, which
  a JSON Schema validator can check after parsing, but identity constraints
  and assertions are not checked at all. Use a validating XML processor, or one
  of the [generators above](#other-generators-for-xsd) when checking facets is
  enough.
- **You edit documents and must keep them as they were.** Comments,
  processing instructions, CDATA markers and formatting are not kept. Use a
  DOM.
- **Documents are too large to hold in memory, and cannot be cut into parts.**
  xmlez parses a whole document into a tree first. It can read a long list
  [in parts](/guide/adapters#large-documents), but for one huge element, use a
  streaming (SAX-style) parser.
- **You query documents rather than bind them.** For XPath, XSLT or
  one-off extraction of a few values, a DOM with XPath is less work.
- **You cannot use TypeScript 7.1 or later to generate.** The generators
  use the native compiler's API. The generated code itself has no such
  requirement.
- **The format is tiny and you only read it.** A parser and ten lines of
  code are simpler than a build step.

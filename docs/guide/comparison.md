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

| Approach                                  | You get                                     | What is left to you                                                                 |
| ----------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------- |
| An XML parser alone                       | A tree or a loosely shaped object           | Types, conversions, required values, namespaces, arrays of one, and writing it back |
| A parser plus a schema validator like Zod | Checked, typed objects                      | A second description to keep in step with the XML, namespaces, order, building XML  |
| Decorators on classes                     | Typed reading and writing                   | Classes only, decorator and metadata settings, no schema in or out                  |
| Types generated from XSD by another tool  | Type declarations                           | The code that reads and writes XML into those types                                 |
| **xmlez**                                 | Types, parser, builder, XSD and JSON Schema | Checking XSD facets at run time (see [below](#when-to-use-something-else))          |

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
[JSON Schema](/guide/json-schema) from it to validate values after parsing.

### Decorators on classes

Decorator-based mappers describe XML on class properties and read the
description at run time. xmlez reads JSDoc tags at build time instead, so:

- interfaces and type aliases work, not only classes (classes
  [work too](/packages/xml-docs#classes));
- there is no reflection, no decorator or metadata compiler setting, and no
  mapping library at run time: the generated module is plain TypeScript that
  imports only `@xmlez/adapter`;
- mistakes in the description are reported when generating, with file and
  line, instead of when a document is read.

### Types generated from XSD

Several tools write TypeScript declarations for an XML Schema. Declarations
alone do not read XML: something still has to turn a document into those
shapes. xsd-codegen writes declarations that carry the mapping in their
tags, so `xml-docs` generates the parser and builder for them, and
[`generateXsd`](/guide/typescript-to-xsd) can write the schema back. This is
tested as a round trip on published schemas: KML, GPX, Maven POM, Sitemaps
and XML Signature.

In languages with mature data binding, such as JAXB for Java or xsdata for
Python, this is the familiar workflow. xmlez is that workflow for TypeScript.

## When to use something else

- **You need to validate documents against an XSD.** Generated parsers check
  what TypeScript types can say: required values, numbers, booleans and
  enumerations. Patterns, ranges and lengths become JSON Schema tags, which
  a JSON Schema validator can check after parsing, but identity constraints
  and assertions are not checked at all. Use a validating XML processor.
- **You edit documents and must keep them as they were.** Comments,
  processing instructions, CDATA markers and formatting are not kept. Use a
  DOM.
- **Documents are too large to hold in memory.** xmlez parses a whole
  document into a tree first. Use a streaming (SAX-style) parser.
- **You query documents rather than bind them.** For XPath, XSLT or
  one-off extraction of a few values, a DOM with XPath is less work.
- **You cannot use TypeScript 7.1 or later to generate.** The generators
  use the native compiler's API. The generated code itself has no such
  requirement.
- **The format is tiny and you only read it.** A parser and ten lines of
  code are simpler than a build step.

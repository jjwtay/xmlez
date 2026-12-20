# Getting started

This page turns a TypeScript interface into a typed XML parser and builder.
To start from an XML Schema instead, follow the
[tutorial](/guide/xsd-to-parser).

## Install

The generator is a development dependency; generated code needs only an
adapter at runtime.

::: code-group

```sh [npm]
npm install --save-dev @xmlez/xml-docs typescript
npm install @xmlez/adapter @xmlez/adapter-fast-xml-parser
```

```sh [pnpm]
pnpm add -D @xmlez/xml-docs typescript
pnpm add @xmlez/adapter @xmlez/adapter-fast-xml-parser
```

```sh [yarn]
yarn add -D @xmlez/xml-docs typescript
yarn add @xmlez/adapter @xmlez/adapter-fast-xml-parser
```

:::

xml-docs needs Node.js 20+ and TypeScript 7.1+.

::: warning Not on npm yet
The packages are not published yet. Until they are, clone
[the repository](https://github.com/jjwtay/xmlez), run `npm install` and
`npm run build`, and install the packages from their folders, for example
`npm install ../xmlez/packages/xml-docs`.
:::

## 1. Describe the XML

Annotate the types with `@xml*` JSDoc tags. Untagged properties are child
elements named after the property; optional properties may be missing from
the XML.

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

This describes documents such as:

```xml
<book id="b1" format="paperback">
  <title>Dune</title>
  <year>1965</year>
  <authors><author role="writer">Frank Herbert</author></authors>
</book>
```

The [tag reference](/packages/xml-docs#tags) lists every tag, including
namespaces, unions of elements, `xsi:type`, `xsi:nil`, mixed content and lists.

## 2. Generate the parser

```sh
npx xml-docs src/book.ts --out src/book.xml.ts
```

`src/book.xml.ts` exports `parseBook` and `buildBook`. Commit it, and add a
script so it stays up to date:

```json
{
  "scripts": {
    "generate": "xml-docs src/book.ts --out src/book.xml.ts",
    "generate:check": "xml-docs src/book.ts --out src/book.xml.ts --check"
  }
}
```

`--check` exits with 1 when the file is out of date, so CI can run it.

## 3. Parse and build

```ts
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

import { buildBook, parseBook } from "./book.xml.js";

const book = parseBook(xml, fastXmlParserAdapter);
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

`book` is a `Book`, so the rest of your code is ordinary typed TypeScript.

## 4. Handle errors

A document that does not match the types throws an `XmlDataError` naming the
location. The location and the reason are also its `path` and `reason`:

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

Malformed XML throws `XmlParseError` from the adapter, and annotations that
xml-docs cannot generate code for are reported at generation time, with
their location:

```text
$ npx xml-docs src/event.ts --out src/event.xml.ts
src/event.ts:3:3 - error: Type 'Date' must be declared in a source file of the program
Found 1 error.
```

## Next steps

- Read the [xml-docs reference](/packages/xml-docs): every tag, namespaces,
  classes and inheritance.
- Generate the types from an XML Schema:
  [XSD to a typed parser](/guide/xsd-to-parser).
- Pick an adapter for your environment:
  [The XML tree and adapters](/guide/adapters).

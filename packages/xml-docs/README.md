# @xmlez/xml-docs

Generate typed XML parsers and builders from your TypeScript types.

Annotate interfaces with `@xml*` JSDoc tags, run `xml-docs`, and get a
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

Invalid documents throw an `Error` that names the location:

```ts
parseBook(`<book id="b1"><title>Dune</title><year>soon</year><authors/></book>`, adapter);
// Error: /book/year: expected a number, got "soon"
```

## Tags

| Tag                        | On                                | Meaning                                                                                                                                                                                            |
| -------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@xmlRoot [name]`          | interface / type alias            | Generates `parse<Type>` and `build<Type>`. The element name defaults to the type name.                                                                                                             |
| `@xmlAttribute [name]`     | property                          | An attribute. Scalar values only.                                                                                                                                                                  |
| `@xmlElement [name]`       | property                          | A child element; on an array, a repeated element. This is the default for untagged properties.                                                                                                     |
| `@xmlText`                 | property                          | The element's text content. Scalar values only, at most one per type.                                                                                                                              |
| `@xmlList [wrapper]`       | array property                    | A wrapper element containing one element per item: `<authors><author/>…</authors>`. Defaults to the property name.                                                                                 |
| `@xmlItem [name]`          | array property                    | With `@xmlList`: the item element name. Defaults to `item`.                                                                                                                                        |
| `@xmlIgnore`               | property                          | Not read or written.                                                                                                                                                                               |
| `@xmlNamespace uri prefix` | interface / type alias            | The type's element names (root, children, list items) are in namespace `uri`: matched by URI whatever prefix the document uses, and written with `prefix`. Attribute names are matched as written. |
| `@xmlKind`                 | property                          | A string literal naming the element, used to tell union members apart (see below).                                                                                                                 |
| `@xmlAny`                  | `XmlNode[]` property              | Child nodes (elements and text) that no other property reads, kept as adapter nodes.                                                                                                               |
| `@xmlAnyAttribute`         | `Record<string, string>` property | Attributes that no other property reads, including namespace declarations. Written after the declared ones.                                                                                        |

Names default to the property name. Optional properties (`?`) may be absent
from the XML; required ones produce an error when missing.

Supported property types are `string`, `number`, `boolean`, string literal
unions (validated on parse), `number` unioned with string literals (such as
`number | "unbounded"`), exported named interfaces or type aliases (nested
elements; an alias may be an intersection such as `Base & { … }`), and arrays
of these. Booleans parse `true`/`false`/`1`/`0`.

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

A non-array union property reads at most one of the members' elements.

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
      --adapter-module <name>   Module providing adapter types and helpers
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

## Limitations

- Put each annotated member on its own line. TypeScript 7 does not attach a
  JSDoc comment to a member that starts on the same line as the previous one.
- Namespaces are per type and apply to element names only. A type without
  `@xmlNamespace` matches names literally, so a prefixed name such as `p:item`
  is a plain name there; a type with one cannot use prefixed element names.
  Attribute names, such as `xml:lang`, are always matched as written. XML names
  are limited to ASCII.
- Generic types and anonymous object types are not supported. Unions must be
  string literals, `number` with string literals, or object types (interfaces
  or intersections) with `@xmlKind`.

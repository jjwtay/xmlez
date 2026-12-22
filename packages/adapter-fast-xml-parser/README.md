# @xmlez/adapter-fast-xml-parser

An [`XmlAdapter`](../adapter) backed by
[fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser).
It works in Node.js, and in browsers with [an override](#in-browsers) for now.

Parsing uses `XMLParser`, well-formedness checks use `fast-xml-validator`, and
serialization uses `fast-xml-builder`.

## Install

```sh
npm install @xmlez/adapter @xmlez/adapter-fast-xml-parser
```

## Usage

```ts
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

const document = fastXmlParserAdapter.parse('<note id="1">Hello <b>world</b></note>');
// [{ note: [{ "#text": "Hello " }, { b: [{ "#text": "world" }] }], ":@": { "@_id": "1" } }]

fastXmlParserAdapter.serialize(document);
// '<note id="1">Hello <b>world</b></note>'
```

`createFastXmlParserAdapter()` returns a new, independent adapter instance.

With [`@xmlez/xml-docs`](../xml-docs), pass the adapter to generated functions:

```ts
const book = parseBook(xml, fastXmlParserAdapter);
```

## In browsers

At the moment, the adapter can fail to load in a browser, with
`Buffer is not defined`. The cause is a dependency of `fast-xml-validator`,
`detailed-xml-validator` 2.2.0. Whether it fails depends on how the app is
built: it does with esbuild, Rollup, the development server of Vite and without
a bundler, but not in production builds of Vite 8 and webpack 5.

In web pages, you can use [`@xmlez/adapter-domparser`](../adapter-domparser)
instead. Web workers have no `DOMParser`. There, or to use this adapter in a web
page, add an override to the `package.json` of the app, and install again:

| Package manager | In `package.json`                                                |
| --------------- | ---------------------------------------------------------------- |
| npm             | `"overrides": { "detailed-xml-validator": "2.1.0" }`             |
| pnpm 10         | `"pnpm": { "overrides": { "detailed-xml-validator": "2.1.0" } }` |
| Yarn 1          | `"resolutions": { "detailed-xml-validator": "2.1.0" }`           |

This changes nothing in how XML is read. Remove the override once
[the crash is fixed](https://github.com/jjwtay/xmlez/issues/29): until then it
keeps the app on 2.1.0, also when a newer version works.

## Behavior

`parse` returns what fast-xml-parser itself returns with these options:

```ts
new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  parseTagValue: false, // keep values as strings
  parseAttributeValue: false,
  trimValues: false, // keep whitespace
  ignoreDeclaration: true,
  ignorePiTags: true,
  htmlEntities: true, // decode character references such as &#65;
});
```

It also makes the normalizations every adapter makes: CDATA and adjacent text
are merged into one `#text` node.

A DOCTYPE's internal subset may declare `#FIXED` attribute defaults and
parameter entities (`<!ENTITY % p "">`), which fast-xml-validator 1.4 and
fast-xml-parser 5.12 reject. The adapter blanks unused parameter entity
declarations, and validates `#FIXED` defaults as plain defaults, so such
documents (the W3C XML Signature schema, for one) are read. A document that
references a parameter entity (`%p;`) is still an error.

Malformed XML throws `XmlParseError`. The message includes the line and
column, and `cause` holds the original fast-xml-validator error:

```ts
fastXmlParserAdapter.parse("<note>");
// XmlParseError: Unclosed tag 'note'. (line 1, column 1)
```

Serialization escapes `&`, `<`, `>` and `\r` in text. In attribute values it
also escapes `"`, tabs and line breaks, so they survive XML attribute
normalization.

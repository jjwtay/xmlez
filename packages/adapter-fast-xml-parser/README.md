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

You can use [`@xmlez/adapter-sax`](../adapter-sax) instead, in web pages and in
web workers, or [`@xmlez/adapter-domparser`](../adapter-domparser) in web pages:
web workers have no `DOMParser`. To use this adapter in a browser, add an
override to the `package.json` of the app, and install again:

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

A DOCTYPE's internal subset may declare attributes (`<!ATTLIST>`) and parameter
entities (`<!ENTITY % p "">`). fast-xml-parser 5.12 and fast-xml-validator 1.4
reject parameter entities, and fast-xml-validator also most declarations of
attributes: those with several attributes, a list of values such as `(x|y)`, or
`#FIXED`. The adapter checks these declarations itself and blanks the
well-formed ones, and it blanks unused parameter entity declarations, so such
documents (the W3C XML Signature schema, for one) are read. A reference to a
parameter entity (`%p;`) is still an error. In a document that declares any,
that includes one in the default value of an attribute, where it is only text.
For fast-xml-parser, the adapter also blanks each `>` in a default value,
which would end the declaration too early.

Default values of attributes are not applied: with `<!ATTLIST a b CDATA "x">` in
the DOCTYPE, `<a/>` is read without `b`.

Processing instructions are not kept. The adapter blanks what is in them before
it parses, since fast-xml-validator 1.4 rejects some of them, such as
`<?xml-stylesheet …?>` at the start of a document, and fast-xml-parser 5.12 can
lose what follows one with a quote in it. An instruction inside of a DOCTYPE is
still an error.

A document that cannot be read throws `XmlParseError`, and `cause` holds the
original error. For most malformed XML, that is one of fast-xml-validator, and
the message includes the line and column:

```ts
fastXmlParserAdapter.parse("<note>");
// XmlParseError: Unclosed tag 'note'. (line 1, column 1)
```

Some well-formed documents are errors too, since fast-xml-parser does not read
them:

- elements named `constructor`, `prototype` or `__proto__`;
- more than 101 nested elements, or 102 when the innermost is empty and written
  as `<a/>`. Writing stops at 102, with an `Error`, so what was read can be
  written.

An attribute named `__proto__` is left out, without an error.

Serialization escapes `&`, `<`, `>` and `\r` in text. In attribute values it
also escapes `"`, tabs and line breaks, so they survive XML attribute
normalization.

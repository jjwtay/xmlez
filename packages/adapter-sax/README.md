# @xmlez/adapter-sax

An [`XmlAdapter`](../adapter) that parses with
[`sax`](https://github.com/isaacs/sax-js). It is the fastest of the adapters,
and works in Node.js, web pages and web workers without further setup.

## Install

```sh
npm install @xmlez/adapter @xmlez/adapter-sax
```

It needs Node.js 22 or later, as `sax` 2 does. The other packages of xmlez work
with Node.js 20.

## Usage

```ts
import { saxAdapter } from "@xmlez/adapter-sax";

const document = saxAdapter.parse('<note id="1">Hi</note>');
// [{ note: [{ "#text": "Hi" }], ":@": { "@_id": "1" } }]

saxAdapter.serialize(document);
// '<note id="1">Hi</note>'
```

Pass it to a generated parser or builder as any other adapter:

```ts
const book = parseBook(xml, saxAdapter);
```

`createSaxAdapter()` makes an adapter of your own. It has no options.

## Compared with the fast-xml-parser adapter

`parse` takes about a quarter of the time that
[`@xmlez/adapter-fast-xml-parser`](../adapter-fast-xml-parser) takes, and
reading a document into types about half. In a bundle it is about 12 kB instead
of 52 kB (minified, gzip).

Both give the same tree for the usual documents. They differ in these:

| Document                                                  | `fastXmlParserAdapter`                                                      | `saxAdapter`                    |
| --------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------- |
| Line breaks and tabs in an attribute value                | kept                                                                        | spaces, as XML 1.0 says         |
| `<` in an attribute, `]]>` in text, `--` in a comment     | read                                                                        | error                           |
| `&foo;` and `&nbsp;`, not declared                        | read                                                                        | error                           |
| `&#0;` and `&#1;`                                         | left out                                                                    | error                           |
| An entity of the DOCTYPE that uses another entity         | not read                                                                    | read                            |
| An entity that is empty or has elements, where it is used | read, elements as text                                                      | error                           |
| Text from entities                                        | at most 100,000 characters more than the references, 10,000 each            | at most 100,000 characters      |
| An external entity that is not used                       | error                                                                       | read                            |
| A parameter entity that is used                           | error                                                                       | read, and the entity is ignored |
| Nested elements                                           | 101, or 102 when the innermost is `<a/>`                                    | 102                             |
| Elements named `constructor`, `prototype`, `__proto__`    | error                                                                       | read                            |
| Names such as `a:b:c` and `:a`                            | error                                                                       | read                            |
| Starts with `<?xml-stylesheet …?>`, without a declaration | [error](https://github.com/jjwtay/xmlez/issues/73)                          | read                            |
| A quote in a processing instruction, as in `<?p it's?>`   | [error, or what follows is lost](https://github.com/jjwtay/xmlez/issues/73) | read                            |
| Writing `'` in an attribute value                         | `&apos;`                                                                    | `'`                             |
| Writing an element with only an empty text                | `<a/>`                                                                      | `<a></a>`                       |

References such as `&#10;` and `&#9;` in an attribute value stay line breaks and
tabs in both, and what one writes, the other reads back the same.

## Behavior

A document that cannot be read throws `XmlParseError`, with the line and column,
counted from 1. `cause` holds the error of `sax` when it found the mistake:

```ts
saxAdapter.parse("<gpx><wpt></gpx>");
// XmlParseError: Expected the end tag </wpt>, found </gpx> (line 1, column 16)
```

`sax` reads some documents that are not well-formed. The adapter rejects them:
`<` in an attribute value, `]]>` in text, characters that XML does not allow,
white space after `<`, references whose letters have another case (`&AMP;`),
and declarations outside of a DOCTYPE, among others.

Limits of what it finds and reads:

- **Inside a DOCTYPE**, only declarations of entities are looked at. Other
  mistakes there can go unnoticed. DTDs and external entities are never fetched,
  and default values of attributes are not added.
- Prefixes without a namespace declaration are read, as in the other adapters,
  and so are halves of surrogate pairs.
- Names with characters past U+FFFF are an error.

Serialization uses `serializeXml` from `@xmlez/adapter`, so the output is the
same in every environment.

## Sources that are not trusted

`sax` says about itself that it is not hardened against malicious input. The
adapter adds two limits, and a document that exceeds one is an error:

- 102 elements in each other;
- 100,000 characters from entities of the DOCTYPE, all references together,
  which stops documents such as "billion laughs".

An entity can use others, up to four in a chain, itself included. A reference to
one that needs more is an error.

The tests also check for a list of hostile documents that the time to read them
grows in proportion to their size: many comments, CDATA sections, references,
attributes and entity declarations, and names and DOCTYPEs that do not end. That
is not a proof for every document. **Limit the size of a document** before you
parse it: the adapter does not.

# The XML tree and adapters

Generated parsers and builders never touch XML text themselves. They go
through an `XmlAdapter`, which turns text into a plain-object tree and back:

```ts
interface XmlAdapter {
  parse(xml: string): XmlDocument;
  serialize(document: XmlDocument): string;
}
```

So you choose the XML engine, and every package works with any of them.

## Choosing an adapter

|                                    | [fast-xml-parser](/packages/adapter-fast-xml-parser)                      | [sax](/packages/adapter-sax)                                              | [DOMParser](/packages/adapter-domparser)   |
| ---------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------ |
| Package                            | `@xmlez/adapter-fast-xml-parser`                                          | `@xmlez/adapter-sax`                                                      | `@xmlez/adapter-domparser`                 |
| Good for                           | the default: servers, CLIs, tests                                         | large or many documents, web workers                                      | the smallest bundles of web pages          |
| Node.js                            | 20 or later                                                               | 22 or later                                                               | with `@xmldom/xmldom` or another DOMParser |
| Browsers                           | with [an override](/packages/adapter-fast-xml-parser#in-browsers) for now | web pages and web workers                                                 | web pages                                  |
| Time to parse                      | 1                                                                         | about ¼                                                                   | depends on the `DOMParser`                 |
| Size in a bundle (minified, gzip)  | 52 kB                                                                     | 12 kB                                                                     | nothing but `@xmlez/adapter` in a browser  |
| Documents that are not well-formed | reads some, such as `<` in an attribute value and `&nbsp;`                | error, apart from [mistakes in a DOCTYPE](/packages/adapter-sax#behavior) | as strict as the `DOMParser`               |
| Entities of the DOCTYPE            | read, but not ones that use others                                        | read, also ones that use others                                           | depends on the `DOMParser`                 |
| Text from entities                 | at most 100,000 characters more than the references                       | at most 100,000 characters                                                | limits of the `DOMParser`                  |
| Nested elements                    | 101                                                                       | 102                                                                       | limits of the `DOMParser`                  |
| Maintenance                        | fast-xml-parser is active, and has several packages of its own            | sax 2 is a rewrite from December 2026, without dependencies               | part of the browser                        |

All of them pass the same [conformance cases](#writing-an-adapter) and give the
same tree for the usual documents, so you can switch at any time. The
[README of the sax adapter](/packages/adapter-sax#compared-with-the-fast-xml-parser-adapter)
lists where it differs from fast-xml-parser.

::: code-group

```ts [fast-xml-parser]
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

const book = parseBook(xml, fastXmlParserAdapter);
```

```ts [sax]
import { saxAdapter } from "@xmlez/adapter-sax";

const book = parseBook(xml, saxAdapter);
```

```ts [DOMParser (browser)]
import { domParserAdapter } from "@xmlez/adapter-domparser";

const book = parseBook(xml, domParserAdapter); // uses globalThis.DOMParser
```

```ts [DOMParser (Node.js)]
import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";
import { createDomParserAdapter } from "@xmlez/adapter-domparser";

class StrictDOMParser extends DOMParser {
  constructor() {
    super({ onError: onErrorStopParsing });
  }
}

const adapter = createDomParserAdapter({ DOMParser: StrictDOMParser });
const book = parseBook(xml, adapter);
```

:::

## The tree

The tree is exactly what fast-xml-parser's `XMLParser` returns with
`preserveOrder: true`:

```ts
// <note id="1">Hello <b>world</b></note>
const document: XmlDocument = [
  {
    note: [{ "#text": "Hello " }, { b: [{ "#text": "world" }] }],
    ":@": { "@_id": "1" },
  },
];
```

- An element is `{ [tagName]: children }`, plus `":@"` with its attributes
  when it has any. Attribute names carry an `@_` prefix.
- A text node is `{ "#text": value }`.
- A document is a one-element array holding the root element.

You meet the tree directly in `@xmlAny` properties, which keep content that
no other property reads as `XmlNode[]`. An element kept there also has the
namespace declarations its names need, copied from further up in the document.
`@xmlez/adapter` has helpers for it:

```ts
import {
  createElement,
  createText,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
  serializeXml,
} from "@xmlez/adapter";

const note = createElement("note", { id: "1" }, [createText("Hello & welcome")]);
getTagName(note); // "note"
getAttributes(note); // { id: "1" }
getChildren(note).filter(isXmlText); // [{ "#text": "Hello & welcome" }]
serializeXml([note]); // '<note id="1">Hello &amp; welcome</note>'
```

## What every adapter does

- `parse` drops the XML declaration, doctype, comments and processing
  instructions; decodes entity and character references; turns CDATA into
  text; merges adjacent text; never produces empty text; and keeps
  whitespace.
- It throws `XmlParseError` for malformed input, or anything other than
  exactly one root element.
- `serialize` escapes values so that `parse(serialize(document))` returns the
  same tree.

The tree is for reading data, not for editing documents. Because comments,
processing instructions, the declaration, the doctype and the difference
between CDATA and text are dropped, parsing a document and serializing it
again keeps its elements, attributes and text but not those. Lossless round
trips are not a goal.

## Large documents

An adapter takes a whole document. For one that is too large for the memory,
`splitXml` cuts it into small documents while it is read, from the `body` of a
`fetch` for example, and any adapter reads those:

```ts
const documents = splitXml(response.body ?? [], {
  roleOf: ({ name }, parents) =>
    parents.length === 0 ? "enter" : name === "{urn:c}member" ? "part" : "keep",
});
for await (const { xml } of documents) {
  const { member } = parseCollection(xml, adapter);
}
```

See [Large documents](/packages/adapter#large-documents) for the roles, the limit
for sources that you do not trust, and how to join what was cut.

## Writing an adapter

`conformanceCases` from `@xmlez/adapter` describes the required behavior as
data. Run it in your adapter's tests:

```ts
import { XmlParseError, conformanceCases } from "@xmlez/adapter";
import { expect, it } from "vitest";

import { myAdapter } from "../src/index.js";

for (const testCase of conformanceCases) {
  it(`${testCase.kind}: ${testCase.name}`, () => {
    switch (testCase.kind) {
      case "parse":
        expect(myAdapter.parse(testCase.xml)).toEqual(testCase.expected);
        break;
      case "reject":
        expect(() => myAdapter.parse(testCase.xml)).toThrow(XmlParseError);
        break;
      case "roundtrip":
        expect(myAdapter.parse(myAdapter.serialize(testCase.document))).toEqual(testCase.document);
        break;
    }
  });
}
```

`serializeXml` serializes a tree the same way in every environment, so an
adapter can use it for `serialize` and only implement `parse`.

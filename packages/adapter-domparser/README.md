# @xmlez/adapter-domparser

An [`XmlAdapter`](../adapter) that parses with the DOM's `DOMParser`: the
browser's built-in one, or any compatible implementation such as
[`@xmldom/xmldom`](https://github.com/xmldom/xmldom) in Node.js.

It has no dependencies besides `@xmlez/adapter`, which makes it a good choice
for browser bundles. It produces the same tree as every other adapter.

## Install

```sh
npm install @xmlez/adapter @xmlez/adapter-domparser
```

## Usage

In a browser, use the default adapter, which uses `globalThis.DOMParser`:

```ts
import { domParserAdapter } from "@xmlez/adapter-domparser";

const document = domParserAdapter.parse('<note id="1">Hi</note>');
// [{ note: [{ "#text": "Hi" }], ":@": { "@_id": "1" } }]

domParserAdapter.serialize(document);
// '<note id="1">Hi</note>'
```

In Node.js, or to use a specific implementation, pass a `DOMParser`
constructor. Configure xmldom to stop on recoverable errors, as browsers do:

```ts
import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";
import { createDomParserAdapter } from "@xmlez/adapter-domparser";

class StrictDOMParser extends DOMParser {
  constructor() {
    super({ onError: onErrorStopParsing });
  }
}

const adapter = createDomParserAdapter({ DOMParser: StrictDOMParser });
```

## Behavior

- Malformed XML throws `XmlParseError`. The adapter handles both styles of
  parser error: implementations that throw (such as xmldom), and browsers
  that return a document containing a `<parsererror>` element.
- `globalThis.DOMParser` is looked up on each `parse`, so the module can be
  imported where no DOM exists. Parsing without one throws an error that
  explains how to pass one.
- Serialization uses `serializeXml` from `@xmlez/adapter`, so the output is the
  same in every environment.
- DOM types are described structurally (`DomParserLike` and related types), so
  the package needs neither the `dom` lib nor a particular DOM implementation.

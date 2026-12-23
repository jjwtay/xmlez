---
"@xmlez/adapter": minor
---

`replaceElements(document, replacements)` replaces elements of a document before it is read, for known content in elements that the types do not have, such as a vendor's wrapper around an element:

```ts
const lenient: XmlAdapter = {
  parse: (xml) =>
    replaceElements(adapter.parse(xml), {
      "{urn:vendor}bundledItem": (element, { nameOf, attributesOf }) => …,
    }),
  serialize: (document) => adapter.serialize(document),
};
parseOrder(xml, lenient);
```

Elements are found by their namespace, whatever prefix the document has. Generated parsers do not change.

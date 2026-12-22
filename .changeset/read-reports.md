---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parsers can tell what they leave out. They read what the types have, and an unknown element, attribute or text was lost without a signal. The new read option `onReport` is called for each, with a `reason`, the `path`, the `name` and a `message`:

```ts
parseKml(xml, adapter, {
  onReport: ({ path, message }) => console.warn(`${path}: ${message}`),
});
// /kml/Placemark/LookAt/roll: unknown element
```

It is also called for what `emptyScalars: "absent"` and `preferElements` leave out. What is read does not change. Later versions can add reasons, so handle one that you do not know as well.

Generate parsers again to use it.

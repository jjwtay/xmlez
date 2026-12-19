# xmlez

The core xmlez library package. It is currently a placeholder that only
exports its version:

```ts
import { VERSION } from "xmlez";

VERSION; // "0.0.0"
```

For working with XML today, see the other packages in this repository:

- [`@xmlez/xml-docs`](../xml-docs): generate typed XML parsers and builders from JSDoc-annotated TypeScript types
- [`@xmlez/xsd`](../xsd): XML Schema 1.0 and 1.1 documents as typed objects
- [`@xmlez/xsd-codegen`](../xsd-codegen): generate TypeScript interfaces, types or classes, annotated for xml-docs, from XML Schema
- [`@xmlez/adapter`](../adapter): the `XmlAdapter` interface and XML tree
- [`@xmlez/adapter-fast-xml-parser`](../adapter-fast-xml-parser): adapter backed by fast-xml-parser
- [`@xmlez/adapter-domparser`](../adapter-domparser): adapter backed by `DOMParser`

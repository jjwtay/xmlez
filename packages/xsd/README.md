# @xmlez/xsd

XML Schema documents as typed objects. One model covers XSD 1.1, which is a
superset of XSD 1.0, so it reads both. `findXsd11Features` tells you whether a
schema uses anything 1.1-only.

The model is a set of TypeScript interfaces in [`src/model.ts`](src/model.ts)
annotated for [`@xmlez/xml-docs`](../xml-docs). The parser and builder in
`src/generated/` are generated from it.

## Install

```sh
npm install @xmlez/xsd @xmlez/adapter-fast-xml-parser
```

Use any [`XmlAdapter`](../adapter), for example
[`@xmlez/adapter-domparser`](../adapter-domparser) in a browser.

## Example

```ts
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { buildSchema, findXsd11Features, parseSchema } from "@xmlez/xsd";

const schema = parseSchema(
  `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
     <xs:element name="note">
       <xs:complexType>
         <xs:sequence>
           <xs:element name="to" type="xs:string" maxOccurs="unbounded"/>
           <xs:element name="body" type="xs:string"/>
         </xs:sequence>
         <xs:assert test="count(to) le 10"/>
       </xs:complexType>
     </xs:element>
   </xs:schema>`,
  fastXmlParserAdapter,
);

for (const item of schema.content) {
  if (item.kind === "element" && item.typeDefinition?.kind === "complexType") {
    item.typeDefinition.particle; // { kind: "sequence", particles: [{ kind: "element", name: "to", maxOccurs: "unbounded", … }, …] }
  }
}

findXsd11Features(schema);
// [{ path: "/schema/element[0]/complexType/assert[0]", feature: "assert element" }]

buildSchema(schema, fastXmlParserAdapter); // XML again
```

## The model

- Each XSD element is an interface whose `kind` is the element's local name
  (`"element"`, `"complexType"`, `"restriction"`, …). Unions such as
  `SchemaContent`, `NestedParticle`, `AttributeDeclaration` and `Facet` let you
  narrow on `kind`.
- Children that XSD lets interleave are kept together in document order:
  `schema.content`, `sequence.particles`, `restriction.facets`,
  `complexType.attributes` (attributes and attribute group references).
- `minOccurs` is a number and `maxOccurs` is `number | "unbounded"`. Boolean
  attributes are booleans.
- QName and list values (`type`, `base`, `ref`, `memberTypes`, `final`, …) are
  kept as written. To resolve prefixes, use the namespace declarations in
  `schema.otherAttributes`, for example `"xmlns:tns": "urn:example"`.
- `otherAttributes` on every element holds attributes the model does not name,
  such as attributes from other namespaces. `appinfo` and `documentation`
  keep their content as adapter nodes.
- Schemas are matched by namespace, so `xs:`, `xsd:` or a default namespace
  all work. `buildSchema` always writes the `xs` prefix and keeps the original
  declarations, which QName values may still need.

It is tested against real-world schemas such as the
[OGC KML 2.2 schema](https://schemas.opengis.net/kml/2.2.0/ogckml22.xsd).

This package reads, writes and loads schema documents. It does not validate
them against the XSD rules or validate instance documents.

## Loading schema sets

`loadSchemaSet` loads a schema together with everything it includes, imports,
redefines or overrides, and indexes the top-level components by qualified name
(Clark notation, `{namespace}local`):

```ts
import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { loadSchemaSet } from "@xmlez/xsd";

const set = await loadSchemaSet("schemas/order.xsd", {
  adapter: fastXmlParserAdapter,
  load: (location) => readFile(location, "utf8"), // or fetch for URLs
});

set.elements.get("{urn:example:order}order"); // { key, node, document }
set.types.get("{urn:example:order}Address");
set.resolveQName("tns:Address", set.documents[0]!); // "{urn:example:order}Address"
set.substitutionGroups.get("{urn:example:order}item"); // keys of its members
set.diagnostics; // [{ severity: "warning", location, message }, …]
```

- Locations are resolved against the including document's location, as file
  paths or URLs. Each document is loaded once.
- A chameleon include (a schema without a target namespace) takes the
  including schema's namespace.
- Components in `redefine` and `override` replace the ones they redefine.
- Documents other than the entry that cannot be loaded or parsed are reported
  as warnings, and loading continues. An import without `schemaLocation` is
  reported unless it is the XSD or `xml` namespace.
- QNames are resolved with the namespace declarations on each document's
  `<schema>` element; declarations on inner elements are not considered.
- `clarkName` and `splitClarkName` convert between names and their parts.

## XSD 1.1 features

`findXsd11Features(schema)` returns `{ path, feature }` for each of these, in
document order:

- the elements `override`, `defaultOpenContent`, `openContent`, `alternative`,
  `assert`, `assertion` and `explicitTimezone`;
- `any` or `group` inside `all`;
- several heads in `substitutionGroup`;
- the attributes `xpathDefaultNamespace` and `defaultAttributes` on `schema`,
  `defaultAttributesApply`, `targetNamespace` on local elements and attributes,
  `inheritable`, `notNamespace`, `notQName`, `ref` on identity constraints,
  and `xpathDefaultNamespace` on `selector` and `field`.

## Development

After changing `src/model.ts`, regenerate the parser:

```sh
npm run generate -w @xmlez/xsd
```

A test fails while the generated file is out of date.

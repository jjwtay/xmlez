# TypeScript to XSD

`generateXsd` from [`@xmlez/xsd`](/packages/xsd) goes the other way: it
writes XML Schema documents for types annotated for xml-docs. Use it to
publish a schema for a format you designed in TypeScript, or to check that
types generated from a schema still describe it.

## Write a schema

```ts
import { writeFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { generateXsdFromFiles } from "@xmlez/xsd";

const { documents, diagnostics } = generateXsdFromFiles({
  files: ["src/library.ts"],
  adapter: fastXmlParserAdapter,
});
for (const { location, xml } of documents) {
  await writeFile(`schemas/${location}`, xml);
}
```

For the `src/library.ts` from the [tutorial](/guide/xsd-to-parser), this
writes `lib.xsd`, named after the `lib` prefix of its namespace:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:lib" elementFormDefault="qualified" xmlns:lib="urn:lib">
  <xs:element name="library" type="lib:LibraryType"/>
  <xs:complexType name="LibraryType">
    <xs:sequence>
      <xs:element name="book" type="lib:Book" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
    <xs:attribute name="name" type="xs:string" use="required"/>
  </xs:complexType>
  <xs:complexType name="Book">
    <xs:sequence>
      <xs:element name="title" type="xs:string"/>
      <xs:element name="pages" type="xs:positiveInteger" minOccurs="0"/>
    </xs:sequence>
    <xs:attribute name="format" type="lib:Format"/>
  </xs:complexType>
  <xs:simpleType name="Format">
    <xs:restriction base="xs:string">
      <xs:enumeration value="hardcover"/>
      <xs:enumeration value="paperback"/>
    </xs:restriction>
  </xs:simpleType>
</xs:schema>
```

`pages` is an `xs:positiveInteger` again because of its JSON Schema tags,
`@asType integer` and `@minimum 1`. The `xs:token` base of `Format` and the
name of the `Library` type are not in the TypeScript, so they come back as
`xs:string` and as the type the root extends.

`generateXsd(model, { adapter })` does the same for a model you read with
`extractModel` from `@xmlez/xml-docs`, using a `Program` you already have.

## How types map

- An `@xmlRoot` type becomes a global element; other object types become
  complex types, and `extends` becomes a `complexContent` extension.
- Properties become local elements in a sequence (`minOccurs="0"` when
  optional, `maxOccurs="unbounded"` for arrays, `nillable="true"` when the
  type allows `null` or a union has an `@xmlNil` member), unions become choices, and
  `@xmlAny` becomes a lax `xs:any`.
- `string`, `number` and `boolean` become `xs:string`, `xs:double` and
  `xs:boolean`; `bigint`, and `number` with `@xmlInteger`, become `xs:integer`; `string` with `@xmlDecimal` becomes `xs:decimal`; string literal unions become enumerations, and exported
  aliases named simple types.
- Doc comments become `xs:documentation`.
- [JSON Schema tags](/packages/xsd#json-schema-tags) refine the types:
  `@asType integer` with bounds picks the built-in integer type, and
  `@minLength`, `@pattern`, `@default` and the rest become facets and values.

## Round trips

A schema says more than TypeScript can: content model order, type names,
attribute groups, `xs:token` bases. Generate the types with `--round-trip`
(`roundTrip: true`) and xsd-codegen also writes
[`@xsd*` tags](/packages/xsd#xsd-tags) recording the rest:

```sh
npx xsd-codegen schemas/library.xsd --out src/library.ts --round-trip
```

`generateXsd` then writes the schema back with the same components. The
OGC KML 2.2, GPX 1.0 and 1.1, Maven POM 4.0.0, Sitemaps 0.9 and W3C XML Signature
schemas are tested this way, in every declaration style.

The `@xsd*` tags leave out what the JSON Schema tags already say, so the
types stay readable; with `--no-json-schema`, the `@xsd*` tags say
everything.

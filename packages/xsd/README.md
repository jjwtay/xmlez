# @xmlez/xsd

XML Schema documents as typed objects. One model covers XSD 1.1, which is a
superset of XSD 1.0, so it reads both. `findXsd11Features` tells you whether a
schema uses anything 1.1-only. `generateXsd` goes the other way: it writes
schemas for TypeScript types annotated for [`@xmlez/xml-docs`](../xml-docs).

The model is a set of TypeScript interfaces in [`src/model.ts`](src/model.ts)
annotated for [`@xmlez/xml-docs`](../xml-docs). The parser and builder in
`src/generated/` are generated from it.

## Install

```sh
npm install @xmlez/xsd @xmlez/adapter-fast-xml-parser
```

Use any [`XmlAdapter`](../adapter), for example
[`@xmlez/adapter-domparser`](../adapter-domparser) in a browser.
`generateXsdFromFiles` reads TypeScript through
[`@xmlez/xml-docs`](../xml-docs) (a dependency) and needs the `typescript`
peer dependency (7.1 or later).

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

## Writing schemas from TypeScript

`generateXsdFromFiles({ files, adapter })` reads annotated TypeScript with
`extractModelFromFiles` from `@xmlez/xml-docs`; `generateXsd(model, { adapter
})` takes a model you extracted. Both return `{ documents, diagnostics }`, one
document per target namespace, each with its `location`, `targetNamespace`, the
`schema` object and its indented `xml`. Problems reading the TypeScript are
error diagnostics, and no documents are written.

```ts
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { generateXsdFromFiles } from "@xmlez/xsd";

const { documents } = generateXsdFromFiles({
  files: ["src/library.ts"],
  adapter: fastXmlParserAdapter,
});
// documents[0].location === "lib.xsd" for `@xmlNamespace urn:lib lib`
```

Without `@xsd*` tags, the types map like this (and
[JSON Schema tags](#json-schema-tags) refine them):

- An `@xmlRoot` type becomes a global element. A root that only adds `@xmlKind`
  to the type it extends becomes an element of that type; otherwise it gets a
  complex type of its own name.
- Other object types become complex types; `extends` becomes a
  `complexContent` extension with only the type's own fields; a type with text
  and no elements becomes `simpleContent`.
- Elements become local elements in a sequence (`minOccurs="0"` when optional,
  `maxOccurs="unbounded"` when an array, `nillable="true"` when the type
  allows `null`); unions become choices; `@xmlAny` becomes a lax `xs:any`. `string`, `number` and `boolean` become `xs:string`,
  `xs:double` and `xs:boolean`; a string-literal union becomes an enumeration,
  an `@xmlTokens` array an `xs:list`, and an exported alias a named simple
  type.
- Documentation comments become `xs:documentation`.
- A namespace's document is named after its prefix (`lib.xsd`), or
  `schema.xsd` without a namespace, and has `elementFormDefault="qualified"`.

### JSON Schema tags

The JSDoc tags of
[ts-json-schema-generator](https://github.com/vega/ts-json-schema-generator)
say some of what a schema says, so they are read too. Where `@xsd*` tags say
the same thing, they come first: `@xsdAttributes type=…` or `simpleType=…`
over a property's type tags, `default=` and `fixed=` over `@default` and
`@const`, `@xsdRestriction` or `@xsdFacets` over an alias's tags, `@xsdList`
over `@minItems` and `@maxItems`, and `@xsdContent` over occurrences. TypeScript written for JSON
Schema, or generated by [`@xmlez/xsd-codegen`](../xsd-codegen) without
`roundTrip`, then gets a schema with its types, facets, occurrences and values:

| Tag                                                              | XSD                                                                                                                                          |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `@asType integer`, `@multipleOf 1`                               | an integer type: the built-in one whose range is the bounds (`positiveInteger` for `@minimum 1`, `unsignedByte` for 0..255), or `xs:integer` |
| `@minimum`, `@exclusiveMinimum`, `@maximum`, `@exclusiveMaximum` | `minInclusive`, `minExclusive`, `maxInclusive`, `maxExclusive`                                                                               |
| `@multipleOf 0.01`                                               | `xs:decimal` with `fractionDigits` (other multiples are reported)                                                                            |
| `@minLength`, `@maxLength`                                       | `length`, or `minLength` and `maxLength`                                                                                                     |
| `@pattern`                                                       | `pattern`, translated from ECMAScript (below)                                                                                                |
| `@format`                                                        | `date-time`, `date`, `time`, `duration`: those types; `uri`, `uri-reference`, `iri`: `xs:anyURI`                                             |
| `@contentEncoding base64`                                        | `xs:base64Binary`                                                                                                                            |
| `@minItems`, `@maxItems`                                         | `minOccurs` and `maxOccurs` of a repeated element; `length` facets of an `@xmlTokens` list                                                   |
| `@default`, `@const`                                             | `default` and `fixed` of an element or attribute; JSON arrays become lists (`[1, 2]` → `"1 2"`)                                              |

The facets of a property whose type is an exported alias restrict that alias,
in an inline simple type. A repeated element's facets and default describe the
array in JSON Schema, so only `@minItems` and `@maxItems` are read on it. Text
in `simpleContent` takes the built-in type of its tags, but not their facets,
since an extension's base must be named: give it an alias instead.

JSON Schema searches for a pattern anywhere in a value, and XSD matches it
against the whole value: `^…$` anchors are removed, and an unanchored side
gets `.*` (`ab?c` becomes `.*(ab?c).*`). `(?:…)` becomes `(…)`, `\$` becomes
`$`, and `\u…` and `\x…` escapes become their characters. Patterns that must
all match, written with lookaheads as xsd-codegen writes the patterns of
several derivation steps (`^(?=(?:A)$)(?:B)$`), become nested restrictions.
Other lookarounds, backreferences, `\b`, `\w`, `\s`, lazy quantifiers, anchors
inside a pattern, `^a|b$`, and Unicode properties other than general
categories (`\p{L}`) cannot be written and are reported as warnings. `\d`
matches any Unicode digit in XSD.

### `@xsd*` tags

A schema says more than TypeScript can. These tags record the rest;
[`@xmlez/xsd-codegen`](../xsd-codegen) writes them with `roundTrip`, so that
the OGC KML schema comes back from TypeScript with the same components. A value
with spaces or special characters is a JSON string: `doc="Some text"`.

| Tag                               | On                     | Meaning                                                                                  |
| --------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------- |
| `@xsdSchema <location>`           | an empty type (holder) | Describes one schema document; the holder's comment is its documentation                 |
| `@xsdTargetNamespace <uri> <pfx>` | holder                 | The document's namespace and prefix                                                      |
| `@xsdPrefix <pfx> <uri>`          | holder                 | A prefix the tags use                                                                    |
| `@xsdImport <uri> [location]`     | holder                 | An `xs:import`                                                                           |
| `@xsdAppinfo <text>`              | holder                 | An `xs:appinfo`                                                                          |
| `@xsdElement name=… k=v …`        | holder                 | A global element with no type of its own in TypeScript (`type=""`: no type)              |
| `@xsdAttribute name=… k=v …`      | holder                 | A global attribute: `type` or `simpleType`, `default`, `fixed`, `doc`                    |
| `@xsdElement k=v …`               | type                   | The type is a global element: `type`, `substitutionGroup`, `abstract`, `default` …       |
| `@xsdComplexType <QName>`         | type                   | The complex type's name                                                                  |
| `@xsdContent <model>`             | type                   | The content model, in the grammar below                                                  |
| `@xsdRestriction <QName>`         | type or alias          | Derives by restriction from the base                                                     |
| `@xsdAnonymous`                   | type or alias          | Written inline where it is used (an alias, where `simpleType=` names it)                 |
| `@xsdWrapper`                     | type                   | TypeScript only (no schema component); uses of it mean its base                          |
| `@xsdAttributes k=v …`            | holder, type, property | Schema, type (`abstract`, `mixed` …), attribute or element (`type`, `default`, `form` …) |
| `@xsdAttributeGroup <QName>`      | attribute property     | The attribute belongs to this attribute group                                            |
| `@xsdAttributeGroupDef <QName>`   | type                   | The type's attributes define the attribute group (it is not a complex type)              |
| `@xsdSimpleType <QName>`          | alias                  | The simple type's name                                                                   |
| `@xsdEnumeration`                 | alias                  | With `@xsdRestriction`: the union's values are its enumeration                           |
| `@xsdFacets k=v …`                | alias                  | Facets, such as `minInclusive=0 pattern="[a-z]+"`                                        |
| `@xsdList <QName>`                | alias                  | An `xs:list` of the item type                                                            |
| `@xsdListItem <alias>`            | alias                  | An `xs:list` of an inline item type, from an `@xsdAnonymous` alias                       |
| `@xsdUnion <QName …>`             | alias                  | An `xs:union` of the member types                                                        |
| `@xsdUnionMember <alias>`         | alias                  | An inline member of the union, from an `@xsdAnonymous` alias (repeatable)                |

`@xsdContent` writes a content model:

```text
particle = model | "ref" QName occurs? | "element" name attrs? occurs? | "any" attrs? occurs?
model    = ("sequence" | "choice" | "all") occurs? doc? "(" [particle {"," particle}] ")"
occurs   = "{" min "," (max | "*") "}"
attrs    = "[" key=value {" " key=value} "]"
```

For example `sequence(ref kml:name{0,1}, choice "Docs." (ref kml:Point,
ref kml:Polygon), element icon{0,*}, any[namespace=##other processContents=lax]{0,*})`.
`element` names a property, whose tags give the local element's type; with
attributes (`element extra[type=xs:int default=2]`) it describes a local
element that has no property of its own, such as one inside mixed content. An
`all` group must be a type's whole content. Attributes, elements and text can
name an `@xsdAnonymous` alias with `simpleType=` for an inline simple type.
`formatContent`, `parseContent`, `formatAttributes`, `parseAttributes` and
`quote` read and write this syntax. Unknown attributes, unknown prefixes and
malformed tags are reported as warnings.

## Development

After changing `src/model.ts`, regenerate the parser:

```sh
npm run generate -w @xmlez/xsd
```

A test fails while the generated file is out of date.

---
"@xmlez/xml-docs": minor
"@xmlez/xsd-codegen": minor
---

Tell same-named elements of different namespaces apart in unions.

- `@xmlez/xml-docs`: `@xmlKind` takes an optional element name (`/** @xmlKind altitudeMode */ kind: "gx:altitudeMode"`), so the kind no longer has to be the element's name; without one, the literal names the element as before. Two members of a union with the same kind are now reported even when their namespaces differ: the generated builder had duplicate `case` labels, did not type-check, and wrote the second element under the first one's name. Members with the same element name in the same namespace are reported as sharing the element name. The model's `ChoiceMember` has a `kind` property and `KindField` an `xmlName` property.
- `@xmlez/xsd-codegen`: the `kindPrefixes` option (`--kind-prefix <namespace>=<prefix>`) prefixes the kinds of a namespace's elements, as in `"gx:Tour"`, and `kindNames` (`--kind-name <element>=<kind>`) sets the kind of single elements. Without them the output is unchanged, and two elements of a union that share a kind are reported as a warning, so `--strict` fails instead of writing types that xml-docs rejects.

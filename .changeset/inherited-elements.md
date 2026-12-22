---
"@xmlez/xsd": minor
"@xmlez/xsd-codegen": minor
---

Elements that a base type and its extension both have are all read and written.

An extension's property replaced the base type's when both had the same name. Valid documents were rejected with `expected at most one <a>, found 2`, content was lost without an error, or the types did not compile. Now:

- the same element becomes one array, with the occurrences of both added up. When it is a single value in the base type, the extension is written with the base type's properties copied and without `extends`, since TypeScript does not allow the array there;
- substitution groups and repeated choices that share an element become one array, across base types and for two references to a substitution group in one type;
- anything else with the same name, such as an attribute and an element or elements of two namespaces, gets another name in the extension, such as `xElement`.

Only types of schemas with such a clash change. For those, code that uses the types can stop compiling: a type can lose its `extends`, a single value can become an array, and a property can get another name.

With `roundTrip`, a type without `extends` has the new tag `@xsdExtension <QName>`, and the properties copied from its base type have `@xsdInherited`. `generateXsd` of `@xmlez/xsd` reads both and writes the extension.

---
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
"@xmlez/xsd-codegen": minor
---

`xsi:type` and `xsi:nil` are read and written on the elements of repeated choices and mixed content, and `xsi:nil` on those of substitution groups. Before, the content of a derived type was dropped, and a nil element was read as an empty one, or was an error.

**xml-docs:** a union can have several members with the same `@xmlKind` for one element. `@xmlType` tells them apart by `xsi:type`, and a member with a property of type `true` with the new tag `@xmlNil` stands for the element with `xsi:nil="true"`. Check for it with `"nil" in item`.

**This changes types written by hand whose members all have both `@xmlKind` and `@xmlType`.** Now `@xmlKind` wins, and the elements have the name of the kind. Before, `@xmlType` won, and the element had the name of the property. The element name changes for reading and for writing, so an optional property can be left out without an error. A union with `null` of such members is reported. Remove `@xmlKind` from the members to keep the name of the property.

**xsd-codegen:** a nillable element in a union gets a member such as `EntryANil`, and a local element whose type has derived types gets one for each type, such as `EntryADerived`. Only such unions change. Code that uses them can stop compiling, since the nil member has no content. An `xsi:type` that the schema does not have is an error there, as it is for an element on its own. The warning that an element loses `xsi:type` or `xsi:nil` in a union is gone, since it no longer does.

**xsd:** `generateXsd` writes one element for the members of one element, with `nillable="true"` when one of them is nil.

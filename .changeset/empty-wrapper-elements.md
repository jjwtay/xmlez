---
"@xmlez/adapter": patch
"@xmlez/xml-docs": patch
---

Leave an empty element out with `emptyScalars: "absent"` when it is read as an object with a required `@xmlText` number, boolean or enumeration. `<altitudeMode/>` was left out when its property was a scalar, but threw `missing required value` when its type was an object, as in a union of elements.

- The element is left out of an optional property, a repeated element, an `@xmlList`, a union, mixed content and an `xsi:type` union. A required element or a root that is empty is still an error.
- It is still an error when the element has child elements, or an attribute that its type reads, since that would be lost. Namespace declarations and `xsi:` attributes do not count.
- Without the option nothing changes. Regenerate parsers to get the fix.
- `@xmlez/adapter`: the documentation of `XmlReadOptions` describes this.

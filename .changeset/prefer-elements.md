---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parsers can keep one element of a union when a document has more than one, with the `preferElements` read option.

- `@xmlez/adapter`: `XmlReadOptions` gains `preferElements`, a list of element names (`{namespace-uri}name`), empty by default.
- `@xmlez/xml-docs`: real KML files have both `<altitudeMode>` and `<gx:altitudeMode>`, where the schema allows one, and were rejected. With `parseKml(xml, adapter, { preferElements: ["{http://www.opengis.net/kml/2.2}altitudeMode"] })`, the listed element is read and the other is left out, without being read or reported. It is still an error when none or several of the elements found are listed, or when the listed one is empty and read as absent. Without the option nothing changes. Regenerate parsers to get the option.
- `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same option.

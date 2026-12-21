---
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

Tell elements with the same local name apart in the error for more than one element of a union. With `<altitudeMode>` and `<gx:altitudeMode>` in one element, the message was `expected at most one of <altitudeMode>, <altitudeMode>, found 2`. Names that several members share are now given with their namespace, as in `<{http://www.opengis.net/kml/2.2}altitudeMode>`; other names are as before. Regenerate parsers to get the new message.

- `@xmlez/xsd`: the schema parser is regenerated.

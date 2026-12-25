---
"@xmlez/adapter-fast-xml-parser": patch
---

`parse` is a little faster: fast-xml-parser no longer makes a string of the path
for each element and each text, which the adapter never used. Trees and errors
stay the same.

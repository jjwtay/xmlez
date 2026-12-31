---
"@xmlez/xml-docs": minor
"@xmlez/xsd-codegen": minor
---

Add the tag `@xmlDefault` to `xml-docs`, and the option `xmlDefaults` (`--xml-default "<type>/<element>=<JSON>"`) to `xsd-codegen`, which writes it. The tag says what a parser fills in for a required attribute or element that is missing or cannot be read, with `errors: "report"` or `"ignore"`, so that the object around it is not lost. Unlike `@default`, it can be an object, and it is not part of the JSON Schema. It is reported as `defaultUsed`. The generator checks that a default fits the type, at every depth. Without the tag and the option, the generated code is the same as before.

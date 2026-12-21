---
"@xmlez/adapter": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

Generated parse functions take read options, the first of which reads booleans in any capitalisation.

- `@xmlez/adapter`: the new `XmlReadOptions` type, with one option so far. `booleans: "ignoreCase"` reads other capitalisations of `true` and `false`, such as `True` and `TRUE`; the default, `"exact"`, reads `true`, `false`, `1` and `0` as before. Other words, such as `yes`, are errors with either.
- `@xmlez/xml-docs`: a generated `parse<Type>` function takes the options as an optional third argument, `parseKml(xml, adapter, { booleans: "ignoreCase" })`. Without it nothing changes. The options change what is read, not what is written: build functions are as before and write `true` and `false`. Generated modules now import the `XmlReadOptions` type from the adapter module, so a module named with `--adapter-module` or `adapterModule` must export it. Regenerate parsers to get the argument.
- `@xmlez/xsd`: the schema parser is regenerated, so `parseSchema` takes the same options.

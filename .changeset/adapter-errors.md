---
"@xmlez/adapter-fast-xml-parser": patch
---

Elements named `toString`, `hasOwnProperty`, `valueOf`, `__defineGetter__`, `__defineSetter__`, `__lookupGetter__` and `__lookupSetter__` keep their names. They were read as `__toString` and so on, without an error.

Everything that `parse` cannot read is now an `XmlParseError`, with the original error as `cause`. Some malformed `DOCTYPE`s, elements named `constructor`, `prototype` or `__proto__`, and documents with too many nested elements threw a plain `Error`. Documents with the most nested elements that can be read can now be written too.

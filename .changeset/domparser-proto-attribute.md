---
"@xmlez/adapter-domparser": patch
---

An attribute named `__proto__` is kept. It was lost without an error, so a parser could not report it either. The changelog of 0.18.0 named `@xmlez/adapter-fast-xml-parser` as the only adapter that leaves it out, which was wrong: this one did too.

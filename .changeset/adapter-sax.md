---
"@xmlez/adapter-sax": minor
---

New package: an adapter backed by [`sax`](https://github.com/isaacs/sax-js) 2. `saxAdapter.parse` takes about a quarter of the time of `fastXmlParserAdapter.parse`, and it works in web pages and web workers without an override. It is stricter about documents that are not well-formed; its README lists the differences. It needs Node.js 22 or later.

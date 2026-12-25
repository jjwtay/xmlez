---
"@xmlez/adapter": minor
---

The new function `splitXml` cuts a large document into small ones that are
complete, while it is read from a stream, or from chunks of text or bytes. So
every adapter and every generated parser can read a document that is too large
for the memory as a whole. A function says for each element whether it is a
container, a part or something to repeat. `maxDocumentSize` limits what a source
that is not trusted can make it hold. Nothing that exists changes.

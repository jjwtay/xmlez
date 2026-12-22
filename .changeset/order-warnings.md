---
"@xmlez/xsd-codegen": minor
---

There is a warning for every content model whose elements can be written back in another order than a document has them.

New are warnings for:

- a repeated sequence, such as `(term, definition)*`: `the order of elements in a repeated sequence is not kept`;
- an element with more than one place, such as `a, b, a`, or a choice of `(a, b)` and `(b, c, a)`: `the order of an element with more than one place in the content is not kept: "a"`;
- mixed content that repeats a choice of elements and an `xs:any`, which gets the existing warning for a repeated choice.

The generated types are the same. With `--strict`, a schema that passed before can fail because of a new warning.

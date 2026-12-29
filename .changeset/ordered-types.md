---
"@xmlez/xsd-codegen": minor
---

Add the option `ordered` (`--ordered <type>`), for types whose elements lose their order: those with a sequence that repeats, such as `(term, definition)*`, or an element with more than one place. The types that it names have one array, `items`, for the elements whose order is lost, as for a repeated choice, and documents are written back in their order. `"*"` stands for every type that loses an order and can keep it. Without the option, the types and the warnings are the same as before.

---
"@xmlez/xsd-codegen": minor
---

An element that is on its own in the content and also in a repeated choice or a substitution group no longer gives types that xml-docs rejects with `Duplicate element name`.

The element is read by one array of the union, in one type and across base types. For `(a|b)*, z, a` it is `items: readonly (RA | RB)[]`, which also has the last `a`. The array does not keep the place of the elements between its parts: `z` is written after it, so the document that is written back is not valid. There is a warning for that: `the order of an element with more than one place in the content is not kept: "a"`.

A member of a union supports neither `xsi:type` nor `xsi:nil`, so an element that supported them on its own gets a warning when it becomes part of the array: `xsi:nil is not supported for an element that is also in a union of elements: "a"`.

Types that xml-docs accepted before do not change. `a, (a|b)*` in one type still has an array for each element.

---
"@xmlez/xml-docs": patch
"@xmlez/xsd": patch
---

Count the elements with the same name in the paths of errors and reports, also in the array of a repeated choice, of `ordered` and of mixed content. For `(a | n)+`, the first `n` after two `a` is now `/r/n[0]`, and was `/r/n[2]`: the index counted all elements of the array. Two elements of an array never have the same path, so `gml:Curve` and `aixm:Curve` in one are `Curve[0]` and `Curve[1]`, as before. Generate your parsers again to get this. What is read and written stays the same, but the index in these paths changes.

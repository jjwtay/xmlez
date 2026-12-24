---
"@xmlez/xsd-codegen": minor
"@xmlez/xml-docs": minor
"@xmlez/xsd": minor
---

The attributes of an element with `xsi:nil="true"`, such as a `nilReason`, can be kept.

- **xsd-codegen:** the option `nilAttributes: "drop" | "keep"`, and `--nil-attributes` on the command line. With `"keep"`, a nillable element whose type has attributes is `Depth | DepthNil` in place of `Depth | null`, and the `@xmlNil` members of unions have the attributes too. The default is `"drop"`, which leaves the output as it is.
- **xml-docs:** a union of one type, or of several that `@xmlType` tells apart, can have an `@xmlNil` member without `@xmlKind`. The message for `@xmlNil` without `@xmlKind` names such a union as well.
- **xsd:** `generateXsd` writes `nillable="true"` for an element with such a union.

With `"keep"`, a nil element without a required attribute is an error, and code tests `"nil" in depth` in place of `depth === null`.

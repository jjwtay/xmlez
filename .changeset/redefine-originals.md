---
"@xmlez/xsd": minor
"@xmlez/xsd-codegen": minor
---

`xs:redefine` keeps what the original component has. A redefinition refers to the original by its own name, and that was read as the redefinition itself: attributes, elements and enumerations were lost, and an extension gave `interface T extends T`, which does not compile. The original of a complex type is now a type of its own:

```ts
export interface T extends TOriginal {
  /** @xmlAttribute */
  readonly added?: string;
}
```

In `@xmlez/xsd`, a component from `xs:redefine` has the one it replaces in the new property `redefines`. `loadSchemaSet` gives a warning when there is no original, and when two redefinitions of the same component do not build on each other.

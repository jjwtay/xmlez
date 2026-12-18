/** An XSD 1.1-only construct found by `findXsd11Features`. */
export interface Xsd11Feature {
  /** Location, e.g. `/schema/complexType[2]/assert[0]` or `/schema/@defaultAttributes`. */
  readonly path: string;
  /** What was found, e.g. `assert element` or `notQName attribute`. */
  readonly feature: string;
}

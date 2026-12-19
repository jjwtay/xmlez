/** Options for {@link greet}. */
export interface Options {
  /**
   * The word to greet with.
   *
   * @defaultValue `"Hello"`
   */
  readonly greeting?: string;
  readonly loud?: boolean;
}

/** A shape, told apart by `kind`. */
export type Shape =
  | { readonly kind: "circle"; readonly radius: number }
  | { readonly kind: "square"; readonly side: number };

export interface Undocumented {
  readonly value: string;
}

/** A tagged record. */
export interface Tagged {
  /** Only in version 2. @deprecated */
  readonly inline?: string;
  /** Written as `@_name`, or mail user@example.com. */
  readonly code?: string;
}

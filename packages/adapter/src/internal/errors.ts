/** Thrown by {@link XmlAdapter.parse} when the input is not a well-formed XML document. */
export class XmlParseError extends Error {
  override readonly name: string = "XmlParseError";
}

/**
 * Thrown by generated parsers when a well-formed document does not match the
 * types: a missing required value, text that is not a number, an unexpected
 * root element and so on. The message is `path + ": " + reason`.
 *
 * @example
 * ```ts
 * try {
 *   parseBook(xml, adapter);
 * } catch (error) {
 *   if (error instanceof XmlDataError) {
 *     console.error(error.path, error.reason); // "/book/year", 'expected a number, got "soon"'
 *   }
 * }
 * ```
 */
export class XmlDataError extends Error {
  override readonly name: string = "XmlDataError";
  /** Where the problem is, such as `/book/authors/author[1]/@role`; `/` for the document. */
  readonly path: string;
  /** What is wrong there, without the path. */
  readonly reason: string;

  /**
   * @param path - Where the problem is.
   * @param reason - What is wrong there.
   * @param options - The standard `Error` options, such as `cause`.
   */
  constructor(path: string, reason: string, options?: ErrorOptions) {
    super(`${path}: ${reason}`, options);
    this.path = path;
    this.reason = reason;
  }
}

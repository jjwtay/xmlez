/** Thrown by {@link XmlAdapter.parse} when the input is not a well-formed XML document. */
export class XmlParseError extends Error {
  override readonly name: string = "XmlParseError";
}

/** Finds the DOCTYPE of a document. */

/** The index of the DOCTYPE, after comments and processing instructions, or -1 without one. */
export function doctypeStart(xml: string): number {
  let index = xml.indexOf("<");
  while (index !== -1) {
    const end = xml.startsWith("<!--", index) ? "-->" : xml.startsWith("<?", index) ? "?>" : "";
    if (end === "") return xml.startsWith("<!DOCTYPE", index) ? index : -1;
    const close = xml.indexOf(end, index + (end === "-->" ? 4 : 2));
    index = close === -1 ? -1 : xml.indexOf("<", close);
  }
  return -1;
}

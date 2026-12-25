/** Where the DOCTYPE and tags start and end. Each takes a time that grows with what it goes over. */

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

/** The end of the DOCTYPE at `start`, over the comments and quoted values in it, or -1 without one. */
export function doctypeEnd(xml: string, start: number): number {
  const mark = /["'[\]>]|<!--|<\?/g;
  mark.lastIndex = start;
  let isInSubset = false;
  for (let match = mark.exec(xml); match !== null; match = mark.exec(xml)) {
    const [found] = match;
    if (found === "[") isInSubset = true;
    else if (found === "]") isInSubset = false;
    else if (found === ">") {
      if (!isInSubset) return mark.lastIndex;
    } else {
      const close = found === "<!--" ? "-->" : found === "<?" ? "?>" : found;
      const end = xml.indexOf(close, mark.lastIndex);
      if (end === -1) return -1;
      mark.lastIndex = end + close.length;
    }
  }
  return -1;
}

/** The end of the tag at `start`, over the quoted values in it, or -1 without one. */
export function tagEnd(xml: string, start: number): number {
  const mark = /["'>]/g;
  mark.lastIndex = start;
  for (let match = mark.exec(xml); match !== null; match = mark.exec(xml)) {
    if (match[0] === ">") return mark.lastIndex;
    const end = xml.indexOf(match[0], mark.lastIndex);
    if (end === -1) return -1;
    mark.lastIndex = end + 1;
  }
  return -1;
}

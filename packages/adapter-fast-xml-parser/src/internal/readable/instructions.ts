/** Replaces processing instructions, which the packages do not read all of. */

import { blank } from "./blank.js";
import { doctypeEnd, tagEnd } from "./bounds.js";
import { NAME } from "./names.js";

/** The start of a processing instruction with a valid name, which is not `xml`. */
const INSTRUCTION = new RegExp(
  String.raw`^<\?(?![Xx][Mm][Ll][ \t\r\n?])${NAME}(?=[ \t\r\n?])`,
  "u",
);

/** `<?p   ?>` in place of `instruction`, with the same line breaks, and as long on its last line. */
function plain(instruction: string): string {
  // A line break directly after the name is what fast-xml-validator does not read.
  const space = instruction[3] === "\n" ? " " : "";
  return `<?p${space}${blank(instruction.slice(3, -2))}?>`;
}

/**
 * `xml` with each processing instruction as `<?p   ?>`. They are dropped
 * anyway, and fast-xml-validator (1.4.4) and fast-xml-parser (5.12) do not read
 * all of them: `<?xml-stylesheet` at the start is taken for the XML
 * declaration, a line break after the name for a part of it, and a quote for
 * the start of a value that can go on past the `?>`.
 */
export function withPlainInstructions(xml: string): string {
  if (!xml.includes("<?", xml.startsWith("<?xml ") ? 1 : 0)) return xml;
  let result = "";
  let copied = 0;
  let index = xml.indexOf("<");
  while (index !== -1) {
    let end: number;
    if (xml.startsWith("<?", index)) {
      const close = xml.indexOf("?>", index + 2);
      if (close === -1) break;
      end = close + 2;
      const instruction = xml.slice(index, end);
      if (INSTRUCTION.test(instruction)) {
        result += xml.slice(copied, index) + plain(instruction);
        copied = end;
      }
    } else if (xml.startsWith("<!--", index)) {
      end = xml.indexOf("-->", index + 4);
    } else if (xml.startsWith("<![CDATA[", index)) {
      end = xml.indexOf("]]>", index);
    } else if (xml.startsWith("<!DOCTYPE", index)) {
      end = doctypeEnd(xml, index);
    } else {
      end = tagEnd(xml, index);
    }
    if (end === -1) break;
    index = xml.indexOf("<", end);
  }
  return result + xml.slice(copied);
}

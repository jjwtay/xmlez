/** Prints XML elements, indented. */

/** An element, with attributes in order; those without a value are left out. */
export interface XmlElement {
  readonly name: string;
  readonly attributes?: Readonly<Record<string, string | undefined>>;
  readonly children?: readonly XmlElement[] | string;
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

const escapeText = (text: string): string =>
  text.replaceAll(/[&<>]/g, (char) => ESCAPES[char] ?? char);

const escapeAttribute = (text: string): string =>
  text
    .replaceAll(/[&<>"]/g, (char) => ESCAPES[char] ?? char)
    .replaceAll(/[\t\n\r]/g, (char) => `&#${char.codePointAt(0)};`);

/** The lines of an element, each with a line break. */
export function print({ name, attributes = {}, children = [] }: XmlElement, indent = ""): string {
  let tag = `${indent}<${name}`;
  let width = tag.length;
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) {
      const attribute = `${key}="${escapeAttribute(value)}"`;
      const wrap = name === "xs:schema" && width + attribute.length > 98;
      tag += wrap ? `\n${indent}    ${attribute}` : ` ${attribute}`;
      width = wrap ? indent.length + 4 + attribute.length : width + attribute.length + 1;
    }
  }
  if (children.length === 0) {
    return `${tag}/>\n`;
  }
  return typeof children === "string"
    ? `${tag}>${escapeText(children)}</${name}>\n`
    : `${tag}>\n${children.map((child) => print(child, `${indent}  `)).join("")}${indent}</${name}>\n`;
}

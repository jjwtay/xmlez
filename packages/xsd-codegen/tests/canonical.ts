/** The canonical form of a document, to compare what two documents say. */

import { getAttributes, getChildren, getTagName, isXmlText, type XmlElement } from "@xmlez/adapter";
import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";

/** What to leave out of a comparison. */
export interface CanonicalOptions {
  /** Local names of elements whose children are compared by name, not by position. */
  readonly unordered?: readonly string[];
  /** Namespaces whose elements and attributes are left out, such as those of extensions. */
  readonly ignored?: readonly string[];
}

/** Says where a schema is, and nothing about the document. */
const SCHEMA_LOCATION =
  /^\{http:\/\/www\.w3\.org\/2001\/XMLSchema-instance\}(noNamespaceS|s)chemaLocation$/;

function isIgnored(name: string, options: CanonicalOptions): boolean {
  return options.ignored?.some((namespace) => name.startsWith(`{${namespace}}`)) === true;
}

type Scope = Readonly<Record<string, string>>;

/** An element without what does not matter: prefixes, attribute order, formatting. */
export interface Canonical {
  /** In Clark notation: `{namespace}local`. */
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly content: readonly (Canonical | string)[];
}

function clarkName(name: string, scope: Scope, isAttribute: boolean): string {
  const colon = name.indexOf(":");
  const prefix = colon === -1 ? "" : name.slice(0, colon);
  // An attribute without a prefix is in no namespace.
  const namespace = isAttribute && prefix === "" ? undefined : scope[prefix];
  const local = name.slice(colon + 1);
  return namespace === undefined || namespace === "" ? local : `{${namespace}}${local}`;
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/**
 * A value as it is written back: `1` and `0` are the booleans `true` and
 * `false`, and a number is written without an exponent. Other text is kept,
 * with its whitespace collapsed (coordinates are often spread over lines).
 */
function canonicalText(text: string): string {
  const collapsed = text.trim().replaceAll(/\s+/g, " ");
  if (collapsed === "true") {
    return "1";
  }
  if (collapsed === "false") {
    return "0";
  }
  return NUMBER.test(collapsed) ? String(Number(collapsed)) : collapsed;
}

/** Namespace declarations are resolved, comments are gone (the adapter drops them), and whitespace between elements is dropped. */
function canonical(element: XmlElement, options: CanonicalOptions, parent: Scope = {}): Canonical {
  const scope: Record<string, string> = { ...parent };
  const entries = Object.entries(getAttributes(element));
  for (const [name, value] of entries) {
    if (name === "xmlns") {
      scope[""] = value;
    } else if (name.startsWith("xmlns:")) {
      scope[name.slice("xmlns:".length)] = value;
    }
  }
  const attributes: Record<string, string> = {};
  for (const [name, value] of entries.toSorted(([a], [b]) => a.localeCompare(b))) {
    if (name !== "xmlns" && !name.startsWith("xmlns:")) {
      const key = clarkName(name, scope, true);
      if (!SCHEMA_LOCATION.test(key) && !isIgnored(key, options)) {
        attributes[key] = canonicalText(value);
      }
    }
  }
  const children = getChildren(element);
  const hasElements = children.some((child) => !isXmlText(child));
  const content: (Canonical | string)[] = [];
  for (const child of children) {
    if (!isXmlText(child)) {
      const node = canonical(child, options, scope);
      if (!isIgnored(node.name, options)) {
        content.push(node);
      }
    } else if (child["#text"].trim() !== "") {
      content.push(hasElements ? child["#text"] : canonicalText(child["#text"]));
    }
  }
  const name = clarkName(getTagName(element), scope, false);
  const local = name.slice(name.indexOf("}") + 1);
  return {
    name,
    attributes,
    content:
      options.unordered?.includes(local) === true
        ? content.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b)))
        : content,
  };
}

function nameOf(node: Canonical | string): string {
  return typeof node === "string" ? "" : node.name;
}

export function canonicalDocument(xml: string, options: CanonicalOptions = {}): Canonical {
  return canonical(adapter.parse(xml)[0], options);
}

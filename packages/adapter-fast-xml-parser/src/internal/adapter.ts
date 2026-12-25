import {
  ATTRIBUTES_KEY,
  ATTRIBUTE_PREFIX,
  TEXT_KEY,
  XmlParseError,
  createElement,
  createText,
  escapeXmlAttribute,
  escapeXmlText,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
  type XmlAdapter,
  type XmlDocument,
  type XmlElement,
  type XmlNode,
} from "@xmlez/adapter";
import XMLBuilder from "fast-xml-builder";
import { XMLParser } from "fast-xml-parser";
import { SyntaxValidator } from "fast-xml-validator";

const CDATA_KEY = "#cdata";

/**
 * How many elements can be around one that is read. XMLParser does not count
 * an innermost `<a/>`, so what it reads can be two deeper than this. The
 * builder has to write all of that.
 */
const MAX_AROUND = 100;

/** A raw node from fast-xml-parser, before normalization. */
type RawNode = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is RawNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRawNodes(value: unknown): readonly RawNode[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** Attribute values without fast-xml-parser's `@_` prefix. */
function readRawAttributes(node: RawNode): Record<string, string> {
  const raw = node[ATTRIBUTES_KEY];
  const attributes: Record<string, string> = {};
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (key.startsWith(ATTRIBUTE_PREFIX)) {
        attributes[key.slice(ATTRIBUTE_PREFIX.length)] = String(value);
      }
    }
  }
  return attributes;
}

/**
 * Normalizes fast-xml-parser's ordered output to the {@link XmlDocument}
 * contract: CDATA (kept separate by `cdataPropName`) and adjacent text are
 * merged into one `#text` node, empty text is dropped, values are strings.
 */
function normalizeChildren(nodes: readonly RawNode[]): XmlNode[] {
  const result: XmlNode[] = [];
  let pendingText = "";
  const flushText = (): void => {
    if (pendingText !== "") {
      result.push(createText(pendingText));
      pendingText = "";
    }
  };
  for (const node of nodes) {
    const tag = Object.keys(node).find((key) => key !== ATTRIBUTES_KEY);
    if (tag === undefined) {
      continue;
    }
    if (tag === TEXT_KEY) {
      pendingText += String(node[tag]);
    } else if (tag === CDATA_KEY) {
      for (const cdata of asRawNodes(node[tag])) {
        pendingText += String(cdata[TEXT_KEY] ?? "");
      }
    } else {
      flushText();
      result.push(normalizeElement(tag, node));
    }
  }
  flushText();
  return result;
}

function normalizeElement(tag: string, node: RawNode): XmlElement {
  return createElement(tag, readRawAttributes(node), normalizeChildren(asRawNodes(node[tag])));
}

/**
 * Escapes values before handing the tree to XMLBuilder, which runs with
 * `processEntities: false` because it does not escape whitespace in attributes.
 */
function escapeNode(node: XmlNode): XmlNode {
  if (isXmlText(node)) {
    return createText(escapeXmlText(node[TEXT_KEY]));
  }
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(getAttributes(node))) {
    attributes[key] = escapeXmlAttribute(value);
  }
  return createElement(getTagName(node), attributes, getChildren(node).map(escapeNode));
}

/** fast-xml-validator throws errors carrying `line` and `col`. */
function positionOf(error: unknown): string {
  if (!(error instanceof Error)) {
    return "";
  }
  const line: unknown = Reflect.get(error, "line");
  const col: unknown = Reflect.get(error, "col");
  return typeof line === "number" && typeof col === "number"
    ? ` (line ${line}, column ${col})`
    : "";
}

/** The internal subset of a DOCTYPE, e.g. `<!DOCTYPE a [ … ]>`. */
const INTERNAL_SUBSET = /<!DOCTYPE[^[>]*\[[\s\S]*?\]\s*>/;

/** A parameter entity declaration, `<!ENTITY % name "value">`. */
const PARAMETER_ENTITY = /<!ENTITY\s+%(?:"[^"]*"|'[^']*'|[^>"'])*>/g;

/** A parameter entity reference, `%name;`. */
const PARAMETER_REFERENCE = /%[A-Za-z_:][\w.:-]*;/;

/** `text` as spaces, keeping line breaks so that reported positions do not move. */
function blank(text: string): string {
  return text.replaceAll(/[^\n]/g, " ");
}

/**
 * Works around what fast-xml-parser (5.12) and fast-xml-validator (1.4) reject
 * in a well-formed internal DTD subset. Neither reads parameter entities, so
 * declarations of unused ones are blanked; a subset that references one is
 * left as it is, to be reported.
 */
function withoutParameterEntities(xml: string): string {
  return xml.replace(INTERNAL_SUBSET, (subset) => {
    const declarations = subset.replaceAll(PARAMETER_ENTITY, blank);
    return PARAMETER_REFERENCE.test(declarations) ? subset : declarations;
  });
}

/**
 * fast-xml-validator (1.4.4) rejects `#FIXED "value"` attribute defaults,
 * which are well-formed. For validation only, they become plain defaults.
 */
function withoutFixed(xml: string): string {
  return xml.replace(INTERNAL_SUBSET, (subset) => subset.replaceAll(/#FIXED(?=\s)/g, blank));
}

/** Runs `read`, with everything it throws as an {@link XmlParseError}. */
function orParseError<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new XmlParseError(`${message}${positionOf(error)}`, { cause: error });
  }
}

/** Creates an {@link XmlAdapter} backed by fast-xml-parser. */
export function createFastXmlParserAdapter(): XmlAdapter {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    // Required for numeric character references (&#65;) to be decoded.
    htmlEntities: true,
    cdataPropName: CDATA_KEY,
    maxNestedTags: MAX_AROUND,
    // No strings of paths, which take time. A callback that gets a path would get
    // an object in place of a string.
    jPath: false,
    // By default, names such as toString are changed, to protect code that uses
    // them as keys. Here, each is the only name in an object of its own.
    onDangerousProperty: (name) => name,
  });
  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    suppressEmptyNode: true,
    processEntities: false,
    format: false,
    maxNestedTags: MAX_AROUND + 2,
  });

  return {
    parse(xml: string): XmlDocument {
      const readable = withoutParameterEntities(xml);
      // XMLParser itself does not check that the document is well-formed.
      orParseError(() => SyntaxValidator.validate(withoutFixed(readable)));
      const raw = orParseError((): unknown => parser.parse(readable));
      const roots = normalizeChildren(asRawNodes(raw)).filter(
        (node): node is XmlElement => !isXmlText(node),
      );
      const [root] = roots;
      if (root === undefined || roots.length !== 1) {
        throw new XmlParseError(`Expected exactly one root element, found ${roots.length}`);
      }
      return [root];
    },
    serialize(document: XmlDocument): string {
      return String(builder.build([escapeNode(document[0])]));
    },
  };
}

/** A shared fast-xml-parser {@link XmlAdapter}. */
export const fastXmlParserAdapter: XmlAdapter = createFastXmlParserAdapter();

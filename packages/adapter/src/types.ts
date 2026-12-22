/**
 * The XML tree is fast-xml-parser's `preserveOrder` output with its default
 * attribute prefix (`@_`): exactly what `new XMLParser({ preserveOrder: true,
 * ignoreAttributes: false })` returns, and what `XMLBuilder` accepts.
 *
 * ```ts
 * [{ book: [{ "#text": "hi" }, { title: [] }], ":@": { "@_id": "1" } }]
 * ```
 */

/** Attribute values keyed by `@_` + qualified name, in document order. */
export type XmlAttributes = Readonly<Record<`@_${string}`, string>>;

/** A text node. CDATA sections are reported as text. */
export interface XmlText {
  readonly "#text": string;
}

/**
 * An element: a single key (the qualified tag name, as written in the source)
 * mapped to its children, plus `":@"` holding its attributes when it has any.
 * Namespace declarations are ordinary `@_xmlns*` attributes.
 */
export interface XmlElement {
  readonly [tagName: string]: readonly XmlNode[] | XmlAttributes | undefined;
  readonly ":@"?: XmlAttributes;
}

/** A child node of an element: an element or a text node. */
export type XmlNode = XmlElement | XmlText;

/** A parsed document: its single root element. */
export type XmlDocument = readonly [XmlElement];

/**
 * Converts between XML text and {@link XmlDocument}.
 *
 * Contract (verified by {@link conformanceCases}):
 * - `parse` returns the document element in a one-element array. The XML
 *   declaration, doctype, comments and processing instructions are dropped.
 * - Entity and character references are decoded; CDATA becomes text; adjacent
 *   text is merged into one node; text is never empty; whitespace is preserved;
 *   `":@"` is present only when the element has attributes.
 * - Malformed input, or input without exactly one root element, throws
 *   {@link XmlParseError}.
 * - `serialize` escapes text and attribute values so that
 *   `parse(serialize(document))` deep-equals `document` (for trees without
 *   empty or adjacent text nodes). It does not emit an XML declaration.
 */
export interface XmlAdapter {
  parse(xml: string): XmlDocument;
  serialize(document: XmlDocument): string;
}

/**
 * How a generated parse function reads a document that differs from its
 * schema. Every option is optional, and without it the document is read
 * exactly as the schema says.
 *
 * The options change what is read, not what is written: a build function
 * writes the namespaces of the types and the canonical values. How it writes
 * them is chosen with {@link XmlWriteOptions}.
 *
 * @example
 * ```ts
 * const book = parseBook(xml, adapter, { booleans: "ignoreCase" });
 * ```
 */
export interface XmlReadOptions {
  /**
   * Namespaces read as another one: a name in a namespace that is a key is
   * read as the same name in the namespace that is its value. This covers
   * element names, prefixed attribute names and the type named by `xsi:type`.
   *
   * The key `""` is a name in no namespace, so a document with no namespace
   * declaration can be read; it does not cover attributes without a prefix. A
   * value of `""` is not allowed: the parse function throws a `TypeError`
   * before it reads the document. Aliases are not chained.
   *
   * Raw `@xmlAny` content and `@xmlAnyAttribute` entries are kept as written,
   * with the namespaces the document declared.
   *
   * @defaultValue `{}`
   *
   * @example
   * ```ts
   * const kml = parseKml(xml, adapter, {
   *   namespaceAliases: { "http://earth.google.com/kml/2.1": "http://www.opengis.net/kml/2.2" },
   * });
   * ```
   */
  readonly namespaceAliases?: Readonly<Record<string, string>>;
  /**
   * `"exact"` reads `true`, `false`, `1` and `0` only. `"ignoreCase"` also
   * reads other capitalisations of `true` and `false`, such as `True` and
   * `TRUE`. Other words, such as `yes`, are errors with either.
   *
   * @defaultValue `"exact"`
   */
  readonly booleans?: "exact" | "ignoreCase";
  /**
   * What an element, attribute or text of a number, boolean or enumeration
   * type is read as when it has no value. `"error"` throws; `"absent"` reads
   * it as if it were not there: an optional one is left out, a required one
   * is a `missing required value` error, and in a repeated element the empty
   * occurrences are left out. An element read as an object whose required text
   * is of such a type is left out as a whole, unless it has child elements or
   * an attribute that its type reads.
   *
   * Empty means no text, or only the white space XML Schema collapses
   * (space, tab, line feed and carriage return). Strings, lists of values and
   * enumerations that have an empty value are not affected.
   *
   * @defaultValue `"error"`
   */
  readonly emptyScalars?: "error" | "absent";
  /**
   * What an integer that a `number` would change, such as `9007199254740993`,
   * is read as where the type says `@xmlInteger`. `"error"` throws; `"round"`
   * reads the nearest `number`. An integer too large for any `number` is an
   * error with either.
   *
   * A `number` without the tag is always rounded, and a `bigint` never.
   *
   * @defaultValue `"error"`
   */
  readonly inexactIntegers?: "error" | "round";
  /**
   * Elements to keep when a document has more than one element of a union
   * where at most one is expected. When exactly one of the elements found is
   * listed, it is read and the others are left out, without being read or
   * reported. Otherwise it is an error, as it is when the listed element is an
   * empty one that `emptyScalars` reads as absent.
   *
   * An element is given by the name its type has: `{namespace-uri}name`, or
   * `name` when it has no namespace. An element in a namespace that
   * `namespaceAliases` reads as that one is found too.
   *
   * @defaultValue `[]`
   *
   * @example
   * ```ts
   * // Reads <altitudeMode> when there is a <gx:altitudeMode> beside it.
   * const kml = parseKml(xml, adapter, {
   *   preferElements: ["{http://www.opengis.net/kml/2.2}altitudeMode"],
   * });
   * ```
   */
  readonly preferElements?: readonly string[];
}

/**
 * How a generated build function writes a document. Every option is optional,
 * and without it the document is written with the prefixes of the types.
 *
 * @example
 * ```ts
 * const xml = buildBook(book, adapter, { prefixes: { "urn:example:books": "" } });
 * // <book xmlns="urn:example:books" …><title>Dune</title></book>
 * ```
 */
export interface XmlWriteOptions {
  /**
   * The prefix to write for a namespace, by its URI. `""` makes it the default
   * namespace, so that its elements have no prefix. A namespace that is not
   * listed keeps the prefix of its `@xmlNamespace` tag, and one that the module
   * does not have is ignored.
   *
   * The declaration of the tag's prefix stays beside the new one, since text
   * can contain it. Attributes in a namespace always have a prefix.
   *
   * The build function throws a `TypeError` before it writes anything when a
   * prefix is not a valid name, when two namespaces would have the same prefix
   * (the ones that stay count too), and for another prefix than `xsi` for the
   * XML Schema instance namespace.
   *
   * @defaultValue `{}`
   */
  readonly prefixes?: Readonly<Record<string, string>>;
}

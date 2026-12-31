/**
 * The XML tree is fast-xml-parser's `preserveOrder` output with its default
 * attribute prefix (`@_`): exactly what `new XMLParser({ preserveOrder: true,
 * ignoreAttributes: false })` returns, and what `XMLBuilder` accepts.
 *
 * ```ts
 * [{ book: [{ "#text": "hi" }, { title: [] }], ":@": { "@_id": "1" } }]
 * ```
 */

import type { XmlDataError } from "./internal/errors.js";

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

/** Names in the namespaces that the document declares, as given to an {@link XmlReplacement}. */
export interface XmlNames {
  /**
   * The name of the element, or of one inside of it: `{namespace-uri}name`, or
   * the name as written when it has no namespace or its prefix is not declared.
   */
  readonly nameOf: (element: XmlElement) => string;
  /**
   * The attributes of the element, or of one inside of it, by their names in
   * the same form. One without a prefix has no namespace. Namespace
   * declarations are left out.
   */
  readonly attributesOf: (element: XmlElement) => Readonly<Record<string, string>>;
}

/**
 * Gives the element to read in the place of another, or `undefined` to leave it
 * as it is. See {@link replaceElements}.
 */
export type XmlReplacement = (element: XmlElement, names: XmlNames) => XmlElement | undefined;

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
   * (space, tab, line feed and carriage return). Strings without
   * `@xmlDecimal`, lists of values and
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
   * listed, it is read and the others are left out, without being read; the
   * option `onReport` tells which. Otherwise it is an error, as it is when the listed element is an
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
  /**
   * Called for what the document has and the result does not, such as an
   * element that its type does not know. Without it, such content is left out
   * without a signal. It does not change what is read, and an error that it
   * throws stops the parse function.
   *
   * There is one report for an unknown element, and none for what is in it.
   * White space, comments, processing instructions, namespace declarations,
   * `xsi:` attributes, and what `@xmlAny` and `@xmlAnyAttribute` keep are not
   * reported. The reports are not in the order of the document, and the
   * document can still be rejected after some of them.
   *
   * @example
   * ```ts
   * const lost: string[] = [];
   * const kml = parseKml(xml, adapter, {
   *   onReport: ({ path, message }) => lost.push(`${path}: ${message}`),
   * });
   * // ["/kml/Placemark/LookAt/roll: unknown element"]
   * ```
   */
  readonly onReport?: (report: XmlReadReport) => void;
  /**
   * What happens to content that does not match the types. `"throw"` rejects
   * the document with an {@link XmlDataError}. `"report"` leaves the content
   * out, tells `onReport`, and reads on:
   *
   * - A value that cannot be read is left out. A list of values, such as
   *   `1 two 3`, is left out as a whole.
   * - Where one element is expected and there are more, the first that can be
   *   read is kept, with those of `preferElements` before the others.
   * - A required attribute or element that is missing or cannot be read gets
   *   the value of its `@xmlDefault` tag, or else of its `@default`. Without
   *   either, the object that needs it is left out, and at the root the document
   *   is rejected after all.
   *
   * What is returned always matches the types. An optional value never gets a
   * default, and neither does the text of an element. A document that is not
   * well-formed is rejected with either.
   *
   * `"report"` needs `onReport`: without it, the parse function throws a
   * `TypeError` before it reads the document. The reports from inside an
   * element come when that element is kept, so most of them come late.
   *
   * `"ignore"` reads the same as `"report"` and makes no reports, which is
   * faster. It needs no `onReport`, and does not call one that is given.
   *
   * @defaultValue `"throw"`
   *
   * @example
   * ```ts
   * const kml = parseKml(xml, adapter, {
   *   errors: "report",
   *   onReport: ({ path, message }) => console.warn(`${path}: ${message}`),
   * });
   * ```
   */
  readonly errors?: "throw" | "report" | "ignore";
  /**
   * What happens to an element with a required property for one member of a
   * substitution group, marked with `@xmlOpenGroup`, when the document has a
   * member there that the types do not know, such as an extension of another
   * vendor. `"error"` throws for the missing member. `"leaveOut"` leaves out
   * the element that has the property, which is the nearest one that is
   * optional or in a list, and tells `onReport` of each unknown element.
   *
   * **What is left out is lost when the document is written again**, with
   * everything else in that element.
   *
   * It stays an error when the element is empty, has an unknown element in no
   * namespace or in a namespace that the types have names in, such as a
   * misspelled one, or has another error, and when nothing around it can be
   * left out. Namespaces are compared after `namespaceAliases`.
   *
   * With `errors: "report"`, which leaves such an element out by itself, this
   * option changes the reports: each unknown element is reported as
   * `"unknownElement"`, and the element around it is not reported as
   * `"invalid"`. A required property with an `@xmlDefault` or a `@default` still
   * gets it.
   *
   * @defaultValue `"error"`
   *
   * @example
   * ```ts
   * const lost: string[] = [];
   * const message = parseMessage(xml, adapter, {
   *   unknownMembers: "leaveOut",
   *   onReport: ({ path }) => lost.push(path),
   * });
   * ```
   */
  readonly unknownMembers?: "error" | "leaveOut";
}

/**
 * Why a generated parse function calls `onReport`:
 *
 * - `"unknownElement"`: the type has no such element there. It can be a known
 *   one in the wrong place.
 * - `"unknownAttribute"`: the type has no such attribute there.
 * - `"unknownText"`: the element has text and its type has none.
 * - `"emptyValue"`: an element or attribute without a value was left out
 *   because of `emptyScalars: "absent"`.
 * - `"notPreferred"`: an element was left out because `preferElements` has
 *   another one.
 * - `"invalid"`: something was left out because it, or something required in
 *   it, cannot be read. Only with `errors: "report"`, as the next two.
 * - `"tooMany"`: an element was left out because one before it was read, and
 *   the type has one.
 * - `"defaultUsed"`: a required value is missing or cannot be read, and is the
 *   one of its `@xmlDefault` or `@default` tag.
 */
export type XmlReadReportReason =
  | "unknownElement"
  | "unknownAttribute"
  | "unknownText"
  | "emptyValue"
  | "notPreferred"
  | "invalid"
  | "tooMany"
  | "defaultUsed";

/**
 * Something in which a document and the result of a generated parse function
 * differ, as given to the read option `onReport` of {@link XmlReadOptions}.
 */
export interface XmlReadReport {
  /**
   * Why there is a report: one of {@link XmlReadReportReason}. Later versions
   * can add reasons, so handle one that you do not know as well.
   */
  readonly reason: XmlReadReportReason | (string & {});
  /**
   * Where it is, as in an {@link XmlDataError}: `/kml/Placemark/LookAt/roll`
   * for an element, `/kml/Placemark/@foo` for an attribute, and the element
   * that has it for text. Elements that are left out get an index when there
   * are several with the same name: `/kml/Placemark/roll[1]`.
   */
  readonly path: string;
  /**
   * The name of the element or attribute: `{namespace-uri}name`, or `name` when
   * it has no namespace, with `namespaceAliases` applied. With a prefix that
   * the document does not declare it is the name as written, such as
   * `gx:Track`. Text has no name.
   */
  readonly name?: string;
  /** What happened, for people: `unknown element`. */
  readonly message: string;
  /**
   * The error that `errors: "report"` did not throw. Its path is where the
   * problem is, which can be inside of what was left out.
   */
  readonly error?: XmlDataError;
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

/** A piece of a document for {@link splitXml}: text, or bytes. It can end anywhere, also inside of a character. */
export type XmlChunk = string | Uint8Array;

/**
 * What {@link splitXml} uses of a `ReadableStream`, such as the `body` of a
 * `Response`. Every `ReadableStream` of text or bytes fits, also where the
 * types of browsers are not there.
 */
export interface XmlStream {
  /** Locks the stream, and gives what reads it. */
  getReader(): {
    read(): Promise<
      | { readonly done: false; readonly value: XmlChunk }
      | { readonly done: true; readonly value?: unknown }
    >;
    cancel(): Promise<void>;
    releaseLock(): void;
  };
}

/**
 * Where {@link splitXml} reads from: a stream, or chunks in an iterable, such
 * as an array or what `createReadStream` of Node.js returns. A single string
 * is one chunk.
 */
export type XmlInput = XmlStream | AsyncIterable<XmlChunk> | Iterable<XmlChunk>;

/** The start tag of an element, for `roleOf` of {@link SplitXmlOptions}. */
export interface XmlStart {
  /**
   * `{namespace-uri}name`, as in {@link replaceElements}. As written when it has
   * no namespace, or a prefix that is not declared.
   */
  readonly name: string;
  /**
   * The attributes by their names as written, with entities resolved. A value
   * with an entity that cannot be resolved is as written.
   */
  readonly attributes: Readonly<Record<string, string>>;
}

/** Options of {@link splitXml}. */
export interface SplitXmlOptions {
  /**
   * What to do with an element. It is not asked for what is inside of a part or
   * a kept element.
   *
   * - `"enter"`: a container. Its children are looked at, and it can go on in
   *   the next document.
   * - `"part"`: stays whole, and comes once. A document can end after it.
   * - `"keep"`: stays whole, and belongs to its container, such as a title.
   *   Before the first part or container beside it, it is **repeated in every
   *   document** in which its container goes on, and read again each time. So it
   *   is for small things: make many or large elements, such as shared styles,
   *   parts. After that, it comes once, in its place.
   *
   * It gets the namespace that is in the document: the read option
   * `namespaceAliases` does not apply here.
   *
   * @param element - The start tag of the element.
   * @param parents - The containers that it is in, from the root. The array
   *   changes later: copy it to keep it.
   */
  readonly roleOf: (element: XmlStart, parents: readonly XmlStart[]) => "enter" | "part" | "keep";
  /**
   * How many characters of new content a document has before the next one begins.
   *
   * @defaultValue 65536
   */
  readonly batchSize?: number;
  /**
   * The most characters that one document can have, with what is repeated in it
   * and the names in `before`. A longer one is an {@link XmlParseError}, which
   * comes while it is read. Set it for sources that you do not trust: a single
   * part or comment can be as long as the source.
   *
   * @defaultValue No limit
   */
  readonly maxDocumentSize?: number;
}

/** A container that goes on from the document before, in {@link XmlSlice}. */
export interface XmlContinued {
  /** The name of the container, as in {@link XmlStart}. */
  readonly name: string;
  /** How many kept elements at its start are repeated from an earlier document. */
  readonly kept: number;
  /**
   * For each name, as in {@link XmlStart}, how many elements directly in it came
   * before and are not in this document. For an element that is not repeated, its
   * index among those with its name is this number and its index in the document.
   * For an index that counts several names together, such as the members of a
   * substitution group, add up their numbers.
   */
  readonly before: ReadonlyMap<string, number>;
}

/** One of the documents that {@link splitXml} makes. */
export interface XmlSlice {
  /** A complete document, for an adapter or a generated parse function. */
  readonly xml: string;
  /**
   * One entry for each container, from the root, that goes on from the document
   * before. Without it, a container that goes on looks like a second one.
   */
  readonly continued: readonly XmlContinued[];
  /** The line where the new content begins in the source, from 1. */
  readonly line: number;
  /** The column where the new content begins in the source, from 1. */
  readonly column: number;
  /** Where the new content begins in `xml`. What is before it is repeated. */
  readonly bodyIndex: number;
}

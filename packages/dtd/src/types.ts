/** Something in the DTD that the schema cannot say, or that looks like a mistake. */
export interface DtdDiagnostic {
  readonly severity: "warning";
  readonly message: string;
  /** The file or URL that it is about. */
  readonly location?: string;
}

/** Options of `dtdToXsd`. */
export interface DtdToXsdOptions {
  /**
   * Returns the text of a DTD or of a file it refers to, given its resolved
   * location: a file path or URL. Read files or `fetch` URLs here.
   */
  readonly load: (location: string) => string | Promise<string>;
  /**
   * The name of the schema documents, without `.xsd`.
   *
   * @defaultValue the name of the DTD's file, without its extension
   */
  readonly name?: string;
  /**
   * The namespace of the elements whose name has no prefix, or `""` for none.
   *
   * @defaultValue the first default of an `xmlns` attribute in the DTD. When
   * every element has a prefix, the namespace of the first one.
   */
  readonly namespace?: string;
  /**
   * Namespaces by prefix, for prefixes that the DTD does not declare with the
   * default of an attribute such as `xmlns:xlink`. They win from the DTD's own.
   */
  readonly namespaces?: Readonly<Record<string, string>>;
}

/** A schema document that `dtdToXsd` made. */
export interface XsdDocument {
  /**
   * Its file name: the name of the first document with `.xsd`, and with the
   * prefix of the namespace for the others, as in `wms.xlink.xsd`. The
   * documents import each other by these names, so keep them together.
   */
  readonly location: string;
  readonly targetNamespace: string | undefined;
  /** The document's XML, indented, with an XML declaration. */
  readonly xml: string;
}

/** What `dtdToXsd` resolves to. */
export interface DtdToXsdResult {
  /** One document per namespace; the first one has the elements without a prefix. */
  readonly documents: readonly XsdDocument[];
  readonly diagnostics: readonly DtdDiagnostic[];
}

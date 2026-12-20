/** The state of one writer run: the model, the prefixes in use and the documents being written. */

import type { ComplexType } from "../../model.js";
import type {
  AliasModel,
  Annotation as TagAnnotation,
  DocumentModel,
  TypeModel,
} from "@xmlez/xml-docs";
import type { SchemaDiagnostic } from "../../types.js";
import { parseAttributes } from "../annotations.js";
import { XML_NAMESPACE, XSD_NAMESPACE } from "../namespace.js";
import { tags } from "./tags.js";
import { type QName, XSD_PREFIX } from "./names.js";
import type { DocumentBuilder } from "./builder.js";

/** What one run of the writer knows so far: the model, the prefixes in use and the documents being written. */
export class WriterState {
  readonly diagnostics: SchemaDiagnostic[] = [];

  readonly types = new Map<string, TypeModel>();

  readonly aliases = new Map<string, AliasModel>();

  /** Prefix → namespace, from holders and `@xmlNamespace`. */
  readonly prefixes = new Map<string, string>();

  /** Namespace → prefix. */
  readonly prefixOf = new Map<string, string>();

  readonly documents = new Map<string, DocumentBuilder>();

  readonly attributeGroups = new Set<string>();

  mainNamespace: string | undefined;

  /**
   * Writes a type's `<complexType>`. Content models refer to anonymous types,
   * so `particles.ts` calls up to `complex-type.ts` through the state instead
   * of through an import.
   */
  readonly complexTypeOf: (type: TypeModel, document: DocumentBuilder) => ComplexType;

  constructor(
    readonly model: DocumentModel,
    complexTypeOf: (state: WriterState, type: TypeModel, document: DocumentBuilder) => ComplexType,
  ) {
    this.complexTypeOf = (type, document) => complexTypeOf(this, type, document);
    for (const type of model.types) {
      this.types.set(type.name, type);
    }
    for (const alias of model.aliases) {
      this.aliases.set(alias.name, alias);
    }
  }

  bind(prefix: string, namespace: string): void {
    if (!this.prefixes.has(prefix)) {
      this.prefixes.set(prefix, namespace);
    }
    if (!this.prefixOf.has(namespace)) {
      this.prefixOf.set(namespace, prefix);
    }
  }

  warn(message: string, location?: string): void {
    this.diagnostics.push({
      severity: "warning",
      message,
      ...(location === undefined ? {} : { location }),
    });
  }

  /** Resolves a QName written in an annotation. */
  resolve(text: string, context: string): QName {
    const colon = text.indexOf(":");
    if (colon === -1) {
      return { namespace: undefined, local: text };
    }
    const prefix = text.slice(0, colon);
    const local = text.slice(colon + 1);
    if (prefix === XSD_PREFIX || prefix === "xsd") {
      return { namespace: XSD_NAMESPACE, local };
    }
    if (prefix === "xml") {
      return { namespace: XML_NAMESPACE, local };
    }
    const namespace = this.prefixes.get(prefix);
    if (namespace === undefined) {
      this.warn(`${context}: unknown prefix "${prefix}" in "${text}"`);
    }
    return { namespace, local };
  }

  /** A QName as written in `document`, declaring its prefix there. */
  write(name: QName, document: DocumentBuilder): string {
    if (name.namespace === undefined) {
      return name.local;
    }
    if (name.namespace === XSD_NAMESPACE) {
      document.used.add(XSD_NAMESPACE);
      return `${XSD_PREFIX}:${name.local}`;
    }
    if (name.namespace === XML_NAMESPACE) {
      return `xml:${name.local}`;
    }
    let prefix = this.prefixOf.get(name.namespace);
    if (prefix === undefined) {
      prefix = `ns${this.prefixOf.size + 1}`;
      this.bind(prefix, name.namespace);
    }
    document.used.add(name.namespace);
    return `${prefix}:${name.local}`;
  }

  rewrite(text: string, document: DocumentBuilder, context: string): string {
    return this.write(this.resolve(text, context), document);
  }

  document(namespace: string | undefined): DocumentBuilder {
    const key = namespace ?? "";
    let document = this.documents.get(key);
    if (document === undefined) {
      const prefix = namespace === undefined ? undefined : this.prefixOf.get(namespace);
      document = {
        location: `${prefix ?? "schema"}.xsd`,
        namespace,
        attributes: new Map(namespace === undefined ? [] : [["elementFormDefault", "qualified"]]),
        imports: [],
        appinfo: [],
        doc: undefined,
        content: [],
        used: new Set(),
        explicit: false,
      };
      if (namespace !== undefined) {
        document.used.add(namespace);
      }
      this.documents.set(key, document);
    }
    return document;
  }

  parse(text: string, allowed: ReadonlySet<string>, context: string): Map<string, string> {
    const parsed = parseAttributes(text);
    if (typeof parsed === "string") {
      this.warn(`${context}: ${parsed}`);
      return new Map();
    }
    const result = new Map<string, string>();
    for (const [key, value] of parsed) {
      if (allowed.has(key)) {
        result.set(key, value);
      } else {
        this.warn(`${context}: unknown attribute "${key}"`);
      }
    }
    return result;
  }

  attributesOf(
    annotations: readonly TagAnnotation[],
    allowed: ReadonlySet<string>,
    context: string,
  ): Map<string, string> {
    const result = new Map<string, string>();
    for (const text of tags(annotations, "xsdAttributes")) {
      for (const [key, value] of this.parse(text, allowed, context)) {
        result.set(key, value);
      }
    }
    return result;
  }
}

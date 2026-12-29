/** The state of one generator run: the schema set, options, reserved names and declarations. */

import {
  type ComplexType,
  type Element,
  type SchemaDocument,
  type SchemaSet,
  type SimpleType,
  XML_NAMESPACE,
  XSD_NAMESPACE,
  splitClarkName,
} from "@xmlez/xsd";

import type { CodegenDiagnostic, CodegenStyle } from "../../types.js";
import type { SimpleInfo } from "../simple.js";
import type { SeparatedSet } from "./originals.js";
import { pascalCase } from "../text.js";
import {
  ANY_TYPE,
  type AliasDecl,
  type Context,
  type Decl,
  GLOBAL_NAMES,
  type ObjectDecl,
  type Prop,
  type Source,
  type UnionMember,
} from "./decl.js";

/**
 * The declarations that the lower layers ask for by name. Building one reads
 * content models, which refer to further declarations, so these calls go up
 * to `declarations.ts` and `complex.ts` through the state instead of through
 * an import.
 */
export interface Resolver {
  /** The TypeScript name for a named type, building its declaration once. */
  type(key: string): string;
  /** The TypeScript name for a global element, building its declaration once. */
  element(key: string): string;
  /** The TypeScript name for an anonymous complex type, building its declaration once. */
  anonymous(node: ComplexType, hint: string, context: Context): string;
  /** The base and properties of an element's content. */
  elementContent(
    node: Element,
    context: Context,
  ): { readonly extends?: string; readonly props: Prop[]; readonly source?: Source };
}

/** In the names of originals while other names are not known; no identifier has it. */
export const UNNAMED = "?";

/** What one run of the generator knows so far: the schema set, options, names and declarations. */
export class GeneratorState {
  /** Set last in the constructor, from the `resolver` argument. */
  readonly resolve: Resolver;

  readonly diagnostics: CodegenDiagnostic[] = [];

  readonly decls: Decl[] = [];

  readonly names = new Set<string>([ANY_TYPE, "XmlNode", ...GLOBAL_NAMES]);

  readonly elementNames = new Map<string, string>();

  readonly typeNames = new Map<string, string>();

  readonly built = new Map<string, Decl>();

  readonly anonymous = new Map<object, ObjectDecl>();

  /** Members of unions for local elements, by element node. */
  readonly members = new Map<object, UnionMember>();

  /** Declarations of elements in unions with `xsi:nil`, by the name and element of the member. */
  readonly nilTypes = new Map<string, string>();

  /** Wrapper declarations that add `xsiType`, by type key and whether it is the default member. */
  readonly typeWrappers = new Map<string, string>();

  /** Complex types derived directly from each complex type, by key. */
  derivations: Map<string, string[]> | undefined;

  readonly order = new Map<object, number>();

  readonly prefixes = new Map<string, string>();

  readonly simpleInfos = new Map<string, SimpleInfo>();

  readonly warnedChoices = new Set<string>();

  /** Pairs of elements already reported as sharing a kind. */
  readonly warnedKinds = new Set<string>();

  /** Restrictions already reported as not checking their values. */
  readonly warnedUnchecked = new Set<object>();

  /** Aliases for inline simple types, with `roundTrip`. */
  readonly anonymousSimpleTypes = new Map<object, string>();

  /** Those aliases by name, with what their JSON Schema tags say. */
  readonly anonymousAliases = new Map<
    string,
    {
      readonly node: SimpleType;
      readonly info: SimpleInfo;
      readonly document: SchemaDocument;
      readonly decl: AliasDecl;
    }
  >();

  /** Types that lose an order of their elements. */
  readonly losesOrder = new Set<ComplexType>();

  /** For ordered types that lose an order in a base type: the name of that one. */
  readonly baseToName = new Map<ComplexType, string>();

  usesXmlNode = false;

  /** While above zero, diagnostics are suppressed (when re-reading inherited attributes). */
  quiet = 0;

  constructor(
    readonly set: SchemaSet,
    readonly style: CodegenStyle,
    readonly roundTrip: boolean,
    /** Whether to write tags for ts-json-schema-generator. */
    readonly jsonSchema: boolean,
    /** Prefixes for the kinds of elements, by namespace. */
    readonly kindPrefixes: ReadonlyMap<string, string>,
    /** Kinds of elements, by Clark name; they win over the prefixes. */
    readonly kindNames: ReadonlyMap<string, string>,
    /** Whether nil elements keep the attributes of their types. */
    readonly keepNilAttributes: boolean,
    /** Whether to tag required references to abstract heads. */
    readonly openGroups: boolean,
    /** Whether numbers keep every digit. */
    readonly numbers: "native" | "exact",
    /** Types that keep the order of their elements in arrays. */
    readonly ordered: ReadonlySet<ComplexType>,
    resolver: (state: GeneratorState) => Resolver,
    /** The originals of `xs:redefine`, which have a name of their own in `set`. */
    readonly separated: Omit<SeparatedSet, "set">,
    /**
     * Names that the originals leave to others. `undefined` when these are not
     * known yet: the originals then have names that no declaration can have.
     */
    othersNames: ReadonlySet<string> | undefined,
  ) {
    let index = 0;
    for (const document of set.documents) {
      for (const item of document.schema.content) {
        this.order.set(item, index++);
        if (item.kind === "redefine" || item.kind === "override") {
          for (const replacement of item.content) {
            this.order.set(replacement, index++);
          }
        }
      }
    }
    for (const { key, node } of set.elements.values()) {
      if (node.abstract !== true) {
        this.elementNames.set(key, this.reserve(pascalCase(splitClarkName(key).local), "Element"));
      }
    }
    for (const { key } of set.types.values()) {
      if (!separated.originals.has(key)) {
        this.typeNames.set(key, this.reserve(pascalCase(splitClarkName(key).local), "Type"));
      }
    }
    for (const key of separated.originals) {
      const name = pascalCase(splitClarkName(key).local);
      this.typeNames.set(
        key,
        othersNames === undefined ? `${name}${UNNAMED}` : this.reserve(name, "Type", othersNames),
      );
    }
    this.resolve = resolver(this);
  }

  /** A free name, which is also none of the names to `avoid`. */
  reserve(base: string, suffix: string, avoid: ReadonlySet<string> = new Set()): string {
    const isTaken = (name: string): boolean => this.names.has(name) || avoid.has(name);
    let name = isTaken(base) ? `${base}${suffix}` : base;
    for (let n = 2; isTaken(name); n++) {
      name = `${base}${suffix}${n}`;
    }
    this.names.add(name);
    return name;
  }

  warn(context: Context | SchemaDocument, message: string): void {
    if (this.quiet > 0) {
      return;
    }
    const document = "document" in context ? context.document : context;
    const text = "label" in context ? `${context.label}: ${message}` : message;
    this.diagnostics.push({ severity: "warning", location: document.location, message: text });
  }

  orderOf(node: object): number {
    return this.order.get(this.separated.sources.get(node) ?? node) ?? Number.MAX_SAFE_INTEGER;
  }

  prefixFor(namespace: string, document: SchemaDocument): string {
    const known = this.prefixes.get(namespace);
    if (known !== undefined) {
      return known;
    }
    const taken = new Set(this.prefixes.values());
    let prefix = Object.entries(document.namespaces).find(
      ([candidate, uri]) => uri === namespace && candidate !== "" && !taken.has(candidate),
    )?.[0];
    for (let n = 1; prefix === undefined || taken.has(prefix); n++) {
      prefix = `ns${n}`;
    }
    this.prefixes.set(namespace, prefix);
    return prefix;
  }

  addDecl<T extends Decl>(decl: T): T {
    this.decls.push(decl);
    return decl;
  }

  /** A QName for a Clark name, in the prefixes the `@xsd*` tags use. */
  qname(key: string, document: SchemaDocument): string {
    const { namespace, local } = splitClarkName(key);
    if (namespace === undefined) {
      return local;
    }
    if (namespace === XSD_NAMESPACE) {
      return `xs:${local}`;
    }
    if (namespace === XML_NAMESPACE) {
      return `xml:${local}`;
    }
    return `${this.prefixFor(namespace, document)}:${local}`;
  }

  /** A QName from the schema, rewritten in the tags' prefixes. */
  qnameOf(qname: string, document: SchemaDocument): string {
    const key = this.set.resolveQName(qname, document);
    return key === undefined ? qname : this.qname(key, document);
  }
}

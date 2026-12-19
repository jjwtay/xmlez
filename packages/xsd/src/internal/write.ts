import {
  createElement,
  createText,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
  type XmlAdapter,
  type XmlElement,
  type XmlNode,
} from "@xmlez/adapter";
import {
  extractModelFromFiles,
  type AliasModel,
  type Annotation as TagAnnotation,
  type DocumentModel,
  type FieldModel,
  type ProgramOptions,
  type ScalarType,
  type TypeModel,
  type ValueType,
} from "@xmlez/xml-docs";

import { buildSchema } from "../generated/schema.xml.js";
import type {
  AllParticle,
  Annotation,
  AnyAttribute,
  Attribute,
  AttributeDeclaration,
  AttributeGroup,
  ComplexType,
  Element,
  Facet,
  Import,
  LocalTypeDefinition,
  NestedParticle,
  Schema,
  SchemaContent,
  SimpleType,
  SimpleTypeRestriction,
  TypeDefParticle,
} from "../model.js";
import type {
  GeneratedSchema,
  GenerateXsdOptions,
  GenerateXsdResult,
  SchemaDiagnostic,
} from "../types.js";
import { parseAttributes, parseContent, type ContentParticle, type Occurs } from "./annotations.js";
import {
  jsonRestriction,
  lengthFacets,
  readJsonTags,
  type JsonRestriction,
  type JsonTags,
} from "./json-schema.js";
import { XML_NAMESPACE, XSD_NAMESPACE } from "./namespace.js";

const XSD_PREFIX = "xs";

interface QName {
  readonly namespace: string | undefined;
  readonly local: string;
}

/** A schema document being written. */
interface DocumentBuilder {
  location: string;
  readonly namespace: string | undefined;
  readonly attributes: Map<string, string>;
  readonly imports: { namespace: string; location: string | undefined }[];
  readonly appinfo: string[];
  doc: string | undefined;
  readonly content: SchemaContent[];
  /** Namespaces whose prefixes the document uses. */
  readonly used: Set<string>;
  /** Whether an `@xsdSchema` holder describes it. */
  explicit: boolean;
}

type TypeReference =
  | { readonly type: string }
  | { readonly typeDefinition: LocalTypeDefinition }
  | Record<string, never>;

const TYPE_KEYS = new Set(["abstract", "final", "block", "mixed"]);
const ELEMENT_KEYS = new Set([
  "name",
  "type",
  "simpleType",
  "substitutionGroup",
  "default",
  "fixed",
  "nillable",
  "abstract",
  "final",
  "block",
  "form",
  "doc",
]);
const ATTRIBUTE_KEYS = new Set(["type", "simpleType", "use", "default", "fixed", "form", "ref"]);
const GLOBAL_ATTRIBUTE_KEYS = new Set(["name", "type", "simpleType", "default", "fixed", "doc"]);
const SCHEMA_KEYS = new Set([
  "elementFormDefault",
  "attributeFormDefault",
  "version",
  "finalDefault",
  "blockDefault",
]);
const FACETS = new Set([
  "minExclusive",
  "minInclusive",
  "maxExclusive",
  "maxInclusive",
  "totalDigits",
  "fractionDigits",
  "length",
  "minLength",
  "maxLength",
  "whiteSpace",
  "pattern",
]);

function tag(annotations: readonly TagAnnotation[], name: string): string | undefined {
  return annotations.find((annotation) => annotation.name === name)?.text;
}

function tags(annotations: readonly TagAnnotation[], name: string): string[] {
  return annotations
    .filter((annotation) => annotation.name === name)
    .map((annotation) => annotation.text);
}

function annotationOf(
  doc: string | undefined,
  appinfo: readonly string[] = [],
): Annotation | undefined {
  if (doc === undefined && appinfo.length === 0) {
    return undefined;
  }
  return {
    kind: "annotation",
    items: [
      ...appinfo.map((text) => ({ kind: "appinfo" as const, content: [{ "#text": text }] })),
      ...(doc === undefined
        ? []
        : [{ kind: "documentation" as const, content: [{ "#text": doc }] }]),
    ],
  };
}

function maxOccursOf(occurs: Occurs): Pick<Element, "maxOccurs"> {
  if (occurs.max === 1) {
    return {};
  }
  return { maxOccurs: occurs.max ?? "unbounded" };
}

function occursAttributes(occurs: Occurs): Pick<Element, "minOccurs" | "maxOccurs"> {
  return { ...(occurs.min === 1 ? {} : { minOccurs: occurs.min }), ...maxOccursOf(occurs) };
}

class Writer {
  readonly diagnostics: SchemaDiagnostic[] = [];
  private readonly types = new Map<string, TypeModel>();
  private readonly aliases = new Map<string, AliasModel>();
  /** Prefix → namespace, from holders and `@xmlNamespace`. */
  private readonly prefixes = new Map<string, string>();
  /** Namespace → prefix. */
  private readonly prefixOf = new Map<string, string>();
  private readonly documents = new Map<string, DocumentBuilder>();
  private readonly attributeGroups = new Set<string>();
  private mainNamespace: string | undefined;

  constructor(private readonly model: DocumentModel) {
    for (const type of model.types) {
      this.types.set(type.name, type);
    }
    for (const alias of model.aliases) {
      this.aliases.set(alias.name, alias);
    }
  }

  run(): void {
    const holders = this.model.types.filter(
      (type) => tag(type.annotations, "xsdSchema") !== undefined,
    );
    for (const holder of holders) {
      this.readHolderNamespaces(holder);
    }
    for (const type of this.model.types) {
      if (type.namespace !== undefined) {
        this.bind(type.namespace.prefix, type.namespace.uri);
      }
      for (const field of type.fields) {
        if ("namespace" in field && field.namespace !== undefined) {
          this.bind(field.namespace.prefix, field.namespace.uri);
        }
      }
    }
    const firstRoot = this.model.types.find((type) => this.model.roots.has(type.name));
    this.mainNamespace =
      holders.length > 0
        ? this.holderNamespace(holders[0])
        : (firstRoot?.namespace?.uri ??
          this.model.types.find((type) => type.namespace !== undefined)?.namespace?.uri);
    for (const holder of holders) {
      this.readHolder(holder);
    }
    this.document(this.mainNamespace);

    // Groups with a definition are written from it, not from where they are used.
    for (const type of this.model.types) {
      const definition = tag(type.annotations, "xsdAttributeGroupDef");
      if (definition !== undefined) {
        this.attributeGroups.add(groupKey(this.resolve(definition, `type ${type.name}`)));
      }
    }
    for (const type of this.model.types) {
      this.writeType(type);
    }
    for (const alias of this.model.aliases) {
      this.writeAlias(alias);
    }
  }

  results(adapter: XmlAdapter): GeneratedSchema[] {
    const builders = [...this.documents.values()].filter(
      (builder) => builder.explicit || builder.content.length > 0,
    );
    return builders.map((builder) => {
      if (!builder.explicit) {
        for (const namespace of builder.used) {
          const other = this.documents.get(namespace);
          if (
            namespace !== builder.namespace &&
            namespace !== XSD_NAMESPACE &&
            other !== undefined
          ) {
            builder.imports.push({ namespace, location: other.location });
          }
        }
      }
      const declarations: Record<string, string> = {};
      for (const namespace of builder.used) {
        if (namespace !== XSD_NAMESPACE && namespace !== XML_NAMESPACE) {
          declarations[`xmlns:${this.prefixOf.get(namespace) ?? ""}`] = namespace;
        }
      }
      const imports: Import[] = builder.imports.map((entry) => ({
        kind: "import",
        namespace: entry.namespace,
        ...(entry.location === undefined ? {} : { schemaLocation: entry.location }),
      }));
      const annotation = annotationOf(builder.doc, builder.appinfo);
      const attributes = Object.fromEntries(builder.attributes);
      const schema: Schema = {
        kind: "schema",
        ...(builder.namespace === undefined ? {} : { targetNamespace: builder.namespace }),
        ...attributes,
        ...(Object.keys(declarations).length === 0 ? {} : { otherAttributes: declarations }),
        content: [
          ...(annotation === undefined ? [] : [annotation]),
          ...imports,
          ...builder.content,
        ],
      };
      return {
        location: builder.location,
        targetNamespace: builder.namespace,
        schema,
        xml: `<?xml version="1.0" encoding="UTF-8"?>\n${indent(buildSchema(schema, adapter), adapter)}\n`,
      };
    });
  }

  // --- namespaces and names ---------------------------------------------------

  private bind(prefix: string, namespace: string): void {
    if (!this.prefixes.has(prefix)) {
      this.prefixes.set(prefix, namespace);
    }
    if (!this.prefixOf.has(namespace)) {
      this.prefixOf.set(namespace, prefix);
    }
  }

  private readHolderNamespaces(holder: TypeModel): void {
    const target = tag(holder.annotations, "xsdTargetNamespace");
    if (target !== undefined) {
      const [uri, prefix] = target.split(/\s+/);
      if (uri !== undefined && prefix !== undefined) {
        this.bind(prefix, uri);
      }
    }
    for (const text of tags(holder.annotations, "xsdPrefix")) {
      const [prefix, uri] = text.split(/\s+/);
      if (uri !== undefined && prefix !== undefined) {
        this.bind(prefix, uri);
      }
    }
  }

  private holderNamespace(holder: TypeModel | undefined): string | undefined {
    const target = holder === undefined ? undefined : tag(holder.annotations, "xsdTargetNamespace");
    return target?.split(/\s+/)[0] || undefined;
  }

  private warn(message: string, location?: string): void {
    this.diagnostics.push({
      severity: "warning",
      message,
      ...(location === undefined ? {} : { location }),
    });
  }

  /** Resolves a QName written in an annotation. */
  private resolve(text: string, context: string): QName {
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
  private write(name: QName, document: DocumentBuilder): string {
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

  private rewrite(text: string, document: DocumentBuilder, context: string): string {
    return this.write(this.resolve(text, context), document);
  }

  private document(namespace: string | undefined): DocumentBuilder {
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

  // --- holders ----------------------------------------------------------------

  private readHolder(holder: TypeModel): void {
    const document = this.document(this.holderNamespace(holder));
    document.explicit = true;
    document.location = tag(holder.annotations, "xsdSchema") ?? document.location;
    document.doc = holder.doc;
    document.attributes.clear();
    const attributes = this.attributesOf(
      holder.annotations,
      SCHEMA_KEYS,
      `schema ${document.location}`,
    );
    for (const [key, value] of attributes) {
      document.attributes.set(key, value);
    }
    document.appinfo.push(...tags(holder.annotations, "xsdAppinfo"));
    for (const text of tags(holder.annotations, "xsdImport")) {
      const [namespace, location] = text.split(/\s+/);
      if (namespace !== undefined) {
        document.imports.push({ namespace, location });
      }
    }
    for (const text of tags(holder.annotations, "xsdAttribute")) {
      const context = `schema ${document.location}`;
      const parsed = this.parse(text, GLOBAL_ATTRIBUTE_KEYS, context);
      const name = parsed.get("name");
      if (name === undefined) {
        this.warn(`${context}: @xsdAttribute needs a name`);
        continue;
      }
      const type = parsed.get("type");
      const inline = parsed.get("simpleType");
      document.content.push({
        kind: "attribute",
        name,
        ...optional(
          "type",
          type === undefined || type === "" ? undefined : this.rewrite(type, document, context),
        ),
        ...optional("default", parsed.get("default")),
        ...optional("fixed", parsed.get("fixed")),
        ...optional("annotation", annotationOf(parsed.get("doc"))),
        ...optional(
          "simpleType",
          inline === undefined ? undefined : this.inlineSimpleType(inline, document, context),
        ),
      });
    }
    for (const text of tags(holder.annotations, "xsdElement")) {
      const context = `schema ${document.location}`;
      const parsed = this.parse(text, ELEMENT_KEYS, context);
      const name = parsed.get("name");
      if (name === undefined) {
        this.warn(`${context}: @xsdElement needs a name`);
        continue;
      }
      document.content.push(this.elementDeclaration(name, parsed, document, undefined, context));
    }
  }

  // --- tag attributes -----------------------------------------------------------

  private parse(text: string, allowed: ReadonlySet<string>, context: string): Map<string, string> {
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

  private attributesOf(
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

  // --- types ------------------------------------------------------------------

  private isHolder(type: TypeModel): boolean {
    return tag(type.annotations, "xsdSchema") !== undefined;
  }

  private isSkipped(type: TypeModel): boolean {
    return this.isHolder(type) || tag(type.annotations, "xsdWrapper") !== undefined;
  }

  private isAnonymous(type: TypeModel): boolean {
    return tag(type.annotations, "xsdAnonymous") !== undefined;
  }

  /** A root, or a type marked `@xsdElement`, declares a global element. */
  private isElement(type: TypeModel): boolean {
    return tag(type.annotations, "xsdElement") !== undefined || this.model.roots.has(type.name);
  }

  /** A root that only adds `kind` to its base declares an element of the base type. */
  private elementBase(type: TypeModel): string | undefined {
    if (
      !this.model.roots.has(type.name) ||
      tag(type.annotations, "xsdElement") !== undefined ||
      type.base === undefined
    ) {
      return undefined;
    }
    const own = type.fields.filter((field) => field.declaredBy === type.name);
    return own.every((field) => field.kind === "kind") ? type.base : undefined;
  }

  /** Whether a named complex type is written for this type. */
  private isComplexType(type: TypeModel): boolean {
    if (this.isSkipped(type) || this.isAnonymous(type)) {
      return false;
    }
    if (tag(type.annotations, "xsdElement") !== undefined) {
      return false;
    }
    return !this.model.roots.has(type.name) || this.elementBase(type) === undefined;
  }

  private complexTypeName(type: TypeModel): QName {
    const tagged = tag(type.annotations, "xsdComplexType");
    if (tagged !== undefined) {
      return this.resolve(tagged, `type ${type.name}`);
    }
    return { namespace: type.namespace?.uri ?? this.mainNamespace, local: type.name };
  }

  private writeType(type: TypeModel): void {
    const groupDefinition = tag(type.annotations, "xsdAttributeGroupDef");
    if (groupDefinition !== undefined) {
      this.writeAttributeGroup(type, groupDefinition);
      return;
    }
    if (this.isSkipped(type)) {
      return;
    }
    if (this.isComplexType(type)) {
      const name = this.complexTypeName(type);
      const document = this.document(name.namespace);
      document.content.push({ ...this.complexType(type, document), name: name.local });
    }
    if (this.isElement(type)) {
      const tagged = tag(type.annotations, "xsdElement");
      const context = `type ${type.name}`;
      const parsed =
        tagged === undefined
          ? new Map<string, string>()
          : this.parse(tagged, ELEMENT_KEYS, context);
      const namespace = type.namespace?.uri ?? this.mainNamespace;
      const name = parsed.get("name") ?? this.model.roots.get(type.name) ?? type.name;
      const document = this.document(namespace);
      if (!parsed.has("type") && tagged === undefined) {
        const base = this.elementBase(type);
        const typeName = base === undefined ? this.complexTypeName(type) : this.typeNameOf(base);
        if (typeName !== undefined) {
          parsed.set("type", this.write(typeName, document));
        }
      }
      document.content.push(
        this.elementDeclaration(
          name,
          parsed,
          document,
          parsed.has("type") ? undefined : type,
          context,
          type.doc,
        ),
      );
    }
  }

  /** An attribute group defined by a type's attributes. */
  private writeAttributeGroup(type: TypeModel, qname: string): void {
    const context = `type ${type.name}`;
    const name = this.resolve(qname, context);
    const document = this.document(name.namespace);
    const anyAttribute = this.anyAttribute(type.fields, context);
    document.content.push({
      kind: "attributeGroup",
      name: name.local,
      ...optional("annotation", annotationOf(type.doc)),
      attributes: this.attributeDeclarations(type.fields, document, context),
      ...optional("anyAttribute", anyAttribute),
    });
  }

  /** A simple type written inline from an `@xsdAnonymous` alias. */
  private inlineSimpleType(
    aliasName: string,
    document: DocumentBuilder,
    context: string,
  ): SimpleType | undefined {
    const alias = this.aliases.get(aliasName);
    if (alias === undefined) {
      this.warn(`${context}: simple type "${aliasName}" is not an exported type alias`);
      return undefined;
    }
    return {
      ...this.simpleType(alias.type, alias.annotations, document, `type ${alias.name}`),
      ...optional("annotation", annotationOf(alias.doc)),
    };
  }

  private elementDeclaration(
    name: string,
    attributes: ReadonlyMap<string, string>,
    document: DocumentBuilder,
    content: TypeModel | undefined,
    context: string,
    doc?: string,
  ): Element {
    const text = (key: string): string | undefined => attributes.get(key);
    const qname = (key: string): string | undefined => {
      const value = text(key);
      return value === undefined || value === ""
        ? undefined
        : this.rewrite(value, document, context);
    };
    const flag = (key: string): boolean | undefined =>
      text(key) === undefined ? undefined : text(key) === "true";
    const annotation = annotationOf(text("doc") ?? doc);
    const inline = text("simpleType");
    const simpleType =
      inline === undefined ? undefined : this.inlineSimpleType(inline, document, context);
    const element: Element = {
      kind: "element",
      name,
      ...optional("type", qname("type")),
      ...optional("substitutionGroup", qname("substitutionGroup")),
      ...optional("default", text("default")),
      ...optional("fixed", text("fixed")),
      ...optional("nillable", flag("nillable")),
      ...optional("abstract", flag("abstract")),
      ...optional("final", text("final")),
      ...optional("block", text("block")),
      ...optional("annotation", annotation),
      // An inline type's documentation is the element's.
      ...(content === undefined
        ? {}
        : { typeDefinition: this.complexType(content, document, false) }),
      ...optional("typeDefinition", simpleType),
    };
    return element;
  }

  /** The schema name of a TypeScript type used as an element's type, or `undefined` if it is anonymous. */
  private typeNameOf(typeName: string): QName | undefined {
    const type = this.types.get(typeName);
    if (type === undefined) {
      const alias = this.aliases.get(typeName);
      return alias === undefined
        ? { namespace: this.mainNamespace, local: typeName }
        : this.simpleTypeName(alias);
    }
    if (this.isAnonymous(type)) {
      return undefined;
    }
    if (tag(type.annotations, "xsdWrapper") !== undefined && type.base !== undefined) {
      return this.typeNameOf(type.base);
    }
    const base = this.elementBase(type);
    if (base !== undefined) {
      return this.typeNameOf(base);
    }
    if (tag(type.annotations, "xsdElement") !== undefined) {
      const parsed = this.parse(
        tag(type.annotations, "xsdElement") ?? "",
        ELEMENT_KEYS,
        `type ${type.name}`,
      );
      const declared = parsed.get("type");
      if (declared !== undefined && declared !== "") {
        return this.resolve(declared, `type ${type.name}`);
      }
    }
    return this.complexTypeName(type);
  }

  /** A complex type definition for `type`, without its name. */
  private complexType(type: TypeModel, document: DocumentBuilder, withDoc = true): ComplexType {
    const context = `type ${type.name}`;
    const attributes = this.attributesOf(type.annotations, TYPE_KEYS, context);
    const restriction = tag(type.annotations, "xsdRestriction");
    const base =
      restriction !== undefined
        ? this.resolve(restriction, context)
        : type.base === undefined || !this.types.has(type.base)
          ? undefined
          : this.typeNameOf(type.base);
    const own =
      base === undefined || restriction !== undefined
        ? type.fields
        : type.fields.filter((field) => field.declaredBy === type.name);
    const declarations = this.attributeDeclarations(own, document, context);
    const anyAttribute = this.anyAttribute(own, context);
    const text = type.fields.find((field) => field.kind === "text");
    const hasElements = type.fields.some((field) =>
      ["element", "list", "choice", "typed", "any"].includes(field.kind),
    );
    const content = tag(type.annotations, "xsdContent");
    const parts = {
      ...(declarations.length === 0 ? {} : { attributes: declarations }),
      ...optional("anyAttribute", anyAttribute),
    };
    const header: ComplexType = {
      kind: "complexType",
      ...optional(
        "mixed",
        attributes.has("mixed") ? attributes.get("mixed") === "true" : undefined,
      ),
      ...optional(
        "abstract",
        attributes.has("abstract") ? attributes.get("abstract") === "true" : undefined,
      ),
      ...optional("final", attributes.get("final")),
      ...optional("block", attributes.get("block")),
      ...optional("annotation", withDoc ? annotationOf(type.doc) : undefined),
    };

    if (
      text !== undefined &&
      !hasElements &&
      content === undefined &&
      attributes.get("mixed") !== "true"
    ) {
      if (base !== undefined) {
        const derivation = restriction === undefined ? "extension" : "restriction";
        return {
          ...header,
          content: {
            kind: "simpleContent",
            derivation: { kind: derivation, base: this.write(base, document), ...parts },
          },
        };
      }
      const textType = this.scalarReference(text, document, context);
      // An extension needs a named base: an inline restriction gives its own.
      const inlineBase =
        "typeDefinition" in textType &&
        textType.typeDefinition.kind === "simpleType" &&
        textType.typeDefinition.derivation.kind === "restriction"
          ? textType.typeDefinition.derivation.base
          : undefined;
      const baseText =
        "type" in textType
          ? textType.type
          : (inlineBase ?? this.write({ namespace: XSD_NAMESPACE, local: "string" }, document));
      return {
        ...header,
        content: {
          kind: "simpleContent",
          derivation: { kind: "extension", base: baseText, ...parts },
        },
      };
    }

    const mixed = own.some((field) => field.kind === "choice" && field.text);
    const particle = this.particleOf(type, own, document, content, context);
    const body = { ...(particle === undefined ? {} : { particle }), ...parts };
    const withMixed = mixed && header.mixed === undefined ? { ...header, mixed: true } : header;
    if (base !== undefined) {
      return {
        ...withMixed,
        content: {
          kind: "complexContent",
          derivation: {
            kind: restriction === undefined ? "extension" : "restriction",
            base: this.write(base, document),
            ...body,
          },
        },
      };
    }
    return { ...withMixed, ...body };
  }

  // --- attributes ---------------------------------------------------------------

  private attributeDeclarations(
    fields: readonly FieldModel[],
    document: DocumentBuilder,
    context: string,
  ): AttributeDeclaration[] {
    const result: AttributeDeclaration[] = [];
    let group: { name: string; members: Attribute[] } | undefined;
    const flush = (): void => {
      if (group === undefined) {
        return;
      }
      const name = this.resolve(group.name, context);
      result.push({ kind: "attributeGroup", ref: this.write(name, document) });
      const key = groupKey(name);
      if (!this.attributeGroups.has(key)) {
        this.attributeGroups.add(key);
        const home = this.document(name.namespace);
        const definition: AttributeGroup = {
          kind: "attributeGroup",
          name: name.local,
          attributes: group.members,
        };
        home.content.push(definition);
      }
      group = undefined;
    };
    for (const field of fields) {
      if (field.kind !== "attribute") {
        continue;
      }
      const attribute = this.attribute(field, document, context);
      const groupName = tag(field.annotations, "xsdAttributeGroup");
      if (groupName === undefined) {
        flush();
        result.push(attribute);
      } else {
        if (group !== undefined && group.name !== groupName) {
          flush();
        }
        group ??= { name: groupName, members: [] };
        group.members.push(attribute);
      }
    }
    flush();
    return result;
  }

  private attribute(
    field: FieldModel & { kind: "attribute" },
    document: DocumentBuilder,
    context: string,
  ): Attribute {
    const where = `${context}, attribute ${field.property}`;
    const attributes = this.attributesOf(field.annotations, ATTRIBUTE_KEYS, where);
    const ref = attributes.get("ref");
    const annotation = annotationOf(field.doc);
    if (ref !== undefined || field.xmlName.startsWith("xml:")) {
      return {
        kind: "attribute",
        ref: ref === undefined ? field.xmlName : this.rewrite(ref, document, where),
        ...(field.optional ? {} : { use: "required" }),
      };
    }
    const qualified = field.namespace !== undefined;
    const formDefault = document.attributes.get("attributeFormDefault") ?? "unqualified";
    const form =
      attributes.get("form") ??
      (qualified === (formDefault === "qualified")
        ? undefined
        : qualified
          ? "qualified"
          : "unqualified");
    const type = this.scalarReference(field, document, where);
    const use = attributes.get("use") ?? (field.optional ? undefined : "required");
    const json = readJsonTags(field.annotations);
    return {
      kind: "attribute",
      name: field.xmlName,
      ...("type" in type ? { type: type.type } : {}),
      ...(use === "optional" || use === "required" || use === "prohibited" ? { use } : {}),
      ...optional("default", attributes.get("default") ?? json.default),
      ...optional("fixed", attributes.get("fixed") ?? json.const),
      ...optional("form", form === "qualified" || form === "unqualified" ? form : undefined),
      ...optional("annotation", annotation),
      ...("typeDefinition" in type && type.typeDefinition.kind === "simpleType"
        ? { simpleType: type.typeDefinition }
        : {}),
    };
  }

  private anyAttribute(fields: readonly FieldModel[], context: string): AnyAttribute | undefined {
    // One that came from an attribute group belongs to the group.
    const field = fields.find(
      (candidate) =>
        candidate.kind === "anyAttribute" &&
        tag(candidate.annotations, "xsdAttributeGroup") === undefined,
    );
    if (field === undefined) {
      return undefined;
    }
    const attributes = this.parse(
      tags(field.annotations, "xsdAttributes").join(" "),
      new Set(["namespace", "processContents"]),
      `${context}, ${field.property}`,
    );
    const processContents = attributes.get("processContents");
    return {
      kind: "anyAttribute",
      ...optional("namespace", attributes.get("namespace")),
      ...(processContents === "skip" || processContents === "lax" || processContents === "strict"
        ? { processContents }
        : processContents === undefined
          ? { processContents: "lax" as const }
          : {}),
    };
  }

  // --- particles ------------------------------------------------------------------

  private particleOf(
    type: TypeModel,
    own: readonly FieldModel[],
    document: DocumentBuilder,
    content: string | undefined,
    context: string,
  ): TypeDefParticle | undefined {
    if (content !== undefined) {
      const parsed = parseContent(content);
      if (typeof parsed === "string") {
        this.warn(`${context}: @xsdContent: ${parsed}`);
        return undefined;
      }
      if (parsed.kind === "all") {
        return {
          kind: "all",
          ...occursAttributes(parsed.occurs),
          ...optional("annotation", annotationOf(parsed.doc)),
          particles: parsed.particles.flatMap((child): AllParticle[] => {
            const written = this.contentParticle(child, type, document, context);
            if (written.kind === "sequence" || written.kind === "choice") {
              this.warn(`${context}: @xsdContent: an all group holds only elements and any`);
              return [];
            }
            return [written];
          }),
        };
      }
      const particle = this.contentParticle(parsed, type, document, context);
      return particle.kind === "element" || particle.kind === "any"
        ? { kind: "sequence", particles: [particle] }
        : particle;
    }
    const particles = own.flatMap((field) => this.fieldParticles(field, document, context));
    return particles.length === 0 ? undefined : { kind: "sequence", particles };
  }

  private contentParticle(
    particle: ContentParticle,
    type: TypeModel,
    document: DocumentBuilder,
    context: string,
  ): NestedParticle {
    switch (particle.kind) {
      case "sequence":
      case "choice":
        return {
          kind: particle.kind,
          ...occursAttributes(particle.occurs),
          ...optional("annotation", annotationOf(particle.doc)),
          particles: particle.particles.map((child) =>
            this.contentParticle(child, type, document, context),
          ),
        };
      case "all":
        // Only a type's whole content can be an all group.
        this.warn(`${context}: @xsdContent: an all group must be the whole content`);
        return {
          kind: "sequence",
          ...occursAttributes(particle.occurs),
          particles: particle.particles.map((child) =>
            this.contentParticle(child, type, document, context),
          ),
        };
      case "ref":
        return {
          kind: "element",
          ref: this.rewrite(particle.name, document, context),
          ...occursAttributes(particle.occurs),
        };
      case "element": {
        if (particle.attributes.size > 0) {
          return {
            ...this.describedElement(particle.property, particle.attributes, document, context),
            ...occursAttributes(particle.occurs),
          };
        }
        const field = type.fields.find((candidate) => candidate.property === particle.property);
        if (field === undefined || (field.kind !== "element" && field.kind !== "typed")) {
          this.warn(
            `${context}: @xsdContent names "${particle.property}", which is not an element property`,
          );
          return { kind: "element", name: particle.property, ...occursAttributes(particle.occurs) };
        }
        return {
          ...this.localElement(field, document, context),
          ...occursAttributes(particle.occurs),
        };
      }
      case "any": {
        const processContents = particle.attributes.get("processContents");
        return {
          kind: "any",
          ...optional("namespace", particle.attributes.get("namespace")),
          ...(processContents === "skip" ||
          processContents === "lax" ||
          processContents === "strict"
            ? { processContents }
            : {}),
          ...occursAttributes(particle.occurs),
        };
      }
    }
  }

  /** The particles a field reads, when there is no `@xsdContent`. */
  private fieldParticles(
    field: FieldModel,
    document: DocumentBuilder,
    context: string,
  ): NestedParticle[] {
    // `@minItems` and `@maxItems` count a repeated element's occurrences.
    const json = readJsonTags(field.annotations);
    const repeated = "repeated" in field && field.repeated;
    const occurs: Occurs = {
      min: field.optional ? 0 : repeated ? (json.minItems ?? 1) : 1,
      max: repeated ? json.maxItems : 1,
    };
    switch (field.kind) {
      case "element":
      case "typed":
        return [{ ...this.localElement(field, document, context), ...occursAttributes(occurs) }];
      case "list": {
        const item: Element = {
          kind: "element",
          name: field.itemName,
          ...this.valueReference(field.type, undefined, document, context),
          minOccurs: json.minItems ?? 0,
          maxOccurs: json.maxItems ?? "unbounded",
        };
        return [
          {
            kind: "element",
            name: field.xmlName,
            ...(field.optional ? { minOccurs: 0 } : {}),
            typeDefinition: {
              kind: "complexType",
              particle: { kind: "sequence", particles: [item] },
            },
          },
        ];
      }
      case "choice": {
        const members = field.members.map((member): Element => {
          const memberType = this.types.get(member.typeName);
          if (memberType !== undefined && this.isElement(memberType)) {
            const namespace = memberType.namespace?.uri ?? this.mainNamespace;
            return {
              kind: "element",
              ref: this.write({ namespace, local: member.xmlName }, document),
            };
          }
          return {
            kind: "element",
            name: member.xmlName,
            ...this.valueReference(
              { kind: "object", name: member.typeName },
              undefined,
              document,
              context,
            ),
          };
        });
        return [
          {
            kind: "choice",
            ...occursAttributes({
              min: field.optional ? 0 : field.repeated ? (json.minItems ?? 1) : 1,
              max: field.text ? undefined : field.repeated ? json.maxItems : 1,
            }),
            particles: members,
          },
        ];
      }
      case "any":
        return [{ kind: "any", processContents: "lax", minOccurs: 0, maxOccurs: "unbounded" }];
      default:
        return [];
    }
  }

  /** A local element described entirely by its attributes in `@xsdContent`. */
  private describedElement(
    name: string,
    attributes: ReadonlyMap<string, string>,
    document: DocumentBuilder,
    context: string,
  ): Element {
    const where = `${context}, element ${name}`;
    for (const key of attributes.keys()) {
      if (!ELEMENT_KEYS.has(key) || key === "name") {
        this.warn(`${where}: unknown attribute "${key}"`);
      }
    }
    const type = attributes.get("type");
    const form = attributes.get("form");
    const nillable = attributes.get("nillable");
    const inlineOf = (alias: string | undefined): SimpleType | undefined =>
      alias === undefined ? undefined : this.inlineSimpleType(alias, document, where);
    return {
      kind: "element",
      name,
      ...optional(
        "type",
        type === undefined || type === "" ? undefined : this.rewrite(type, document, where),
      ),
      ...optional("default", attributes.get("default")),
      ...optional("fixed", attributes.get("fixed")),
      ...optional("nillable", nillable === undefined ? undefined : nillable === "true"),
      ...optional("block", attributes.get("block")),
      ...(form === "qualified" || form === "unqualified" ? { form } : {}),
      ...optional("annotation", annotationOf(attributes.get("doc"))),
      ...optional("typeDefinition", inlineOf(attributes.get("simpleType"))),
    };
  }

  private localElement(
    field: FieldModel & { kind: "element" | "typed" },
    document: DocumentBuilder,
    context: string,
  ): Element {
    const where = `${context}, element ${field.property}`;
    const attributes = this.attributesOf(field.annotations, ELEMENT_KEYS, where);
    const formDefault = document.attributes.get("elementFormDefault") ?? "unqualified";
    const qualified = field.namespace !== undefined;
    const defaultForm = attributes.get("form");
    const form =
      defaultForm ??
      (qualified === (formDefault === "qualified")
        ? undefined
        : qualified
          ? "qualified"
          : "unqualified");
    const declaredType = attributes.get("type");
    const inline = attributes.get("simpleType");
    let type: TypeReference;
    if (inline !== undefined) {
      const simpleType = this.inlineSimpleType(inline, document, where);
      type = simpleType === undefined ? {} : { typeDefinition: simpleType };
    } else if (declaredType !== undefined) {
      type = declaredType === "" ? {} : { type: this.rewrite(declaredType, document, where) };
    } else if (field.kind === "typed") {
      const member =
        field.members.find((candidate) => candidate.typeName === field.fallback) ??
        field.members[0];
      type =
        member === undefined
          ? {}
          : this.valueReference(
              { kind: "object", name: member.typeName },
              undefined,
              document,
              where,
            );
    } else {
      // The tags of a repeated element describe the array, not each value.
      const annotations = field.repeated ? [] : field.annotations;
      type = this.valueReference(field.type, field.alias, document, where, annotations);
    }
    const json = field.repeated
      ? { default: undefined, const: undefined }
      : readJsonTags(field.annotations);
    return {
      kind: "element",
      name: field.xmlName,
      ...("type" in type ? { type: type.type } : {}),
      ...optional("default", attributes.get("default") ?? json.default),
      ...optional("fixed", attributes.get("fixed") ?? json.const),
      ...optional(
        "nillable",
        attributes.has("nillable") ? attributes.get("nillable") === "true" : undefined,
      ),
      ...optional("block", attributes.get("block")),
      ...optional("form", form === "qualified" || form === "unqualified" ? form : undefined),
      ...optional("annotation", annotationOf(field.doc)),
      ...("typeDefinition" in type ? { typeDefinition: type.typeDefinition } : {}),
    };
  }

  // --- type references ----------------------------------------------------------

  private valueReference(
    value: ValueType,
    alias: string | undefined,
    document: DocumentBuilder,
    context: string,
    annotations: readonly TagAnnotation[] = [],
  ): TypeReference {
    if (value.kind !== "object") {
      return this.scalarTypeReference(value, alias, document, context, annotations);
    }
    const type = this.types.get(value.name);
    if (type !== undefined && this.isAnonymous(type)) {
      return { typeDefinition: this.complexType(type, document) };
    }
    const name = this.typeNameOf(value.name);
    return name === undefined ? {} : { type: this.write(name, document) };
  }

  /** The type of an attribute or text field. */
  private scalarReference(
    field: FieldModel & { kind: "attribute" | "text" },
    document: DocumentBuilder,
    context: string,
  ): TypeReference {
    const attributes = this.attributesOf(
      field.annotations,
      new Set([...ATTRIBUTE_KEYS, ...ELEMENT_KEYS]),
      context,
    );
    const inline = attributes.get("simpleType");
    if (inline !== undefined) {
      const simpleType = this.inlineSimpleType(inline, document, context);
      return simpleType === undefined ? {} : { typeDefinition: simpleType };
    }
    const declared = attributes.get("type");
    if (declared !== undefined) {
      return declared === "" ? {} : { type: this.rewrite(declared, document, context) };
    }
    return this.scalarTypeReference(field.type, field.alias, document, context, field.annotations);
  }

  /**
   * The type of a value: its alias, or a built-in type, restricted by the
   * JSON Schema tags among `annotations`.
   */
  private scalarTypeReference(
    scalar: ScalarType,
    alias: string | undefined,
    document: DocumentBuilder,
    context: string,
    annotations: readonly TagAnnotation[] = [],
  ): TypeReference {
    const jsonTags = readJsonTags(annotations);
    const named = alias === undefined ? undefined : this.aliases.get(alias);
    if (named !== undefined) {
      const type = this.write(this.simpleTypeName(named), document);
      // Facets on a property of a named type restrict that type.
      const kind = named.type.kind;
      const facets =
        kind === "tokens"
          ? lengthFacets(jsonTags.minItems, jsonTags.maxItems)
          : kind === "enum"
            ? []
            : this.jsonFacets(kind, { ...jsonTags, integer: false }, context).facets;
      return facets.length === 0
        ? { type }
        : {
            typeDefinition: {
              kind: "simpleType",
              derivation: { kind: "restriction", base: type, facets },
            },
          };
    }
    if (scalar.kind === "number" || scalar.kind === "string" || scalar.kind === "boolean") {
      const { base, facets, innerPatterns } = this.jsonFacets(scalar.kind, jsonTags, context);
      const type = this.write({ namespace: XSD_NAMESPACE, local: base }, document);
      return facets.length === 0
        ? { type }
        : {
            typeDefinition: {
              kind: "simpleType",
              derivation: restrictionOf(type, facets, innerPatterns),
            },
          };
    }
    return { typeDefinition: this.simpleType(scalar, annotations, document, context) };
  }

  /** The built-in type and facets JSON Schema tags give a scalar; reports what cannot be written. */
  private jsonFacets(
    kind: "number" | "string" | "boolean",
    jsonTags: JsonTags,
    context: string,
  ): JsonRestriction {
    const restriction = jsonRestriction(kind, jsonTags);
    for (const problem of restriction.problems) {
      this.warn(`${context}: ${problem}`);
    }
    return restriction;
  }

  // --- simple types ---------------------------------------------------------------

  private simpleTypeName(alias: AliasModel): QName {
    const tagged = tag(alias.annotations, "xsdSimpleType");
    return tagged === undefined
      ? { namespace: this.mainNamespace, local: alias.name }
      : this.resolve(tagged, `type ${alias.name}`);
  }

  private writeAlias(alias: AliasModel): void {
    if (tag(alias.annotations, "xsdAnonymous") !== undefined) {
      return;
    }
    const name = this.simpleTypeName(alias);
    const document = this.document(name.namespace);
    const context = `type ${alias.name}`;
    const attributes = this.parse(
      tags(alias.annotations, "xsdAttributes").join(" "),
      new Set(["final"]),
      context,
    );
    document.content.push({
      ...this.simpleType(alias.type, alias.annotations, document, context),
      name: name.local,
      ...optional("final", attributes.get("final")),
      ...optional("annotation", annotationOf(alias.doc)),
    });
  }

  private simpleType(
    scalar: ScalarType,
    annotations: readonly TagAnnotation[],
    document: DocumentBuilder,
    context: string,
  ): SimpleType {
    const list = tag(annotations, "xsdList");
    const listItem = tag(annotations, "xsdListItem");
    if (list !== undefined || listItem !== undefined || scalar.kind === "tokens") {
      const inlineItem =
        listItem === undefined ? undefined : this.inlineSimpleType(listItem, document, context);
      const itemType =
        listItem !== undefined
          ? optional("simpleType", inlineItem)
          : list !== undefined
            ? { itemType: this.rewrite(list, document, context) }
            : scalar.kind === "tokens"
              ? this.listItem(scalar.item, document, context)
              : {};
      const listType: SimpleType = {
        kind: "simpleType",
        derivation: { kind: "list", ...itemType },
      };
      // A list's `@minItems` and `@maxItems` restrict its length.
      // Unless @xsdList describes the list, `@minItems` and `@maxItems` restrict its length.
      const lengths =
        list === undefined && listItem === undefined
          ? lengthFacets(...this.itemCounts(annotations))
          : [];
      return lengths.length === 0
        ? listType
        : {
            kind: "simpleType",
            derivation: { kind: "restriction", simpleType: listType, facets: lengths },
          };
    }
    const union = tag(annotations, "xsdUnion");
    const unionMembers = tags(annotations, "xsdUnionMember");
    if (union !== undefined || unionMembers.length > 0) {
      const memberTypes = (union ?? "")
        .split(/\s+/)
        .filter((member) => member !== "")
        .map((member) => this.rewrite(member, document, context))
        .join(" ");
      const simpleTypes = unionMembers.flatMap(
        (member) => this.inlineSimpleType(member.trim(), document, context) ?? [],
      );
      return {
        kind: "simpleType",
        derivation: {
          kind: "union",
          ...(memberTypes === "" ? {} : { memberTypes }),
          ...(simpleTypes.length === 0 ? {} : { simpleTypes }),
        },
      };
    }
    if (
      scalar.kind === "enum" &&
      scalar.allowNumber &&
      tag(annotations, "xsdRestriction") === undefined
    ) {
      return {
        kind: "simpleType",
        derivation: {
          kind: "union",
          memberTypes: this.write({ namespace: XSD_NAMESPACE, local: "double" }, document),
          simpleTypes: [
            this.simpleType(
              { kind: "enum", values: scalar.values, allowNumber: false },
              [],
              document,
              context,
            ),
          ],
        },
      };
    }
    const restriction = tag(annotations, "xsdRestriction");
    // JSON Schema tags say what @xsdRestriction and @xsdFacets would.
    const json =
      (scalar.kind === "number" || scalar.kind === "string" || scalar.kind === "boolean") &&
      restriction === undefined &&
      tags(annotations, "xsdFacets").length === 0
        ? this.jsonFacets(scalar.kind, readJsonTags(annotations), context)
        : undefined;
    const base =
      restriction !== undefined
        ? this.rewrite(restriction, document, context)
        : this.write(
            { namespace: XSD_NAMESPACE, local: json?.base ?? builtinOf(scalar) ?? "string" },
            document,
          );
    const facets: Facet[] = [
      ...(json?.facets ?? []),
      ...(scalar.kind === "enum" &&
      (restriction === undefined || tag(annotations, "xsdEnumeration") !== undefined)
        ? scalar.values.map((value): Facet => ({ kind: "enumeration", value }))
        : []),
      ...this.facets(annotations, context),
    ];
    if (json !== undefined && json.innerPatterns.length > 0) {
      return { kind: "simpleType", derivation: restrictionOf(base, facets, json.innerPatterns) };
    }
    return {
      kind: "simpleType",
      derivation: { kind: "restriction", base, ...(facets.length === 0 ? {} : { facets }) },
    };
  }

  /** The `@minItems` and `@maxItems` of a list, from its JSON Schema tags. */
  private itemCounts(
    annotations: readonly TagAnnotation[],
  ): [min: number | undefined, max: number | undefined] {
    const jsonTags = readJsonTags(annotations);
    return [jsonTags.minItems, jsonTags.maxItems];
  }

  private listItem(
    item: ScalarType,
    document: DocumentBuilder,
    context: string,
  ): { itemType: string } | { simpleType: SimpleType } {
    const builtin = builtinOf(item);
    return builtin === undefined
      ? { simpleType: this.simpleType(item, [], document, context) }
      : { itemType: this.write({ namespace: XSD_NAMESPACE, local: builtin }, document) };
  }

  private facets(annotations: readonly TagAnnotation[], context: string): Facet[] {
    const result: Facet[] = [];
    for (const text of tags(annotations, "xsdFacets")) {
      const parsed = parseAttributes(text);
      if (typeof parsed === "string") {
        this.warn(`${context}: ${parsed}`);
        continue;
      }
      for (const [kind, value] of parsed) {
        const facet = facetOf(kind, value);
        if (facet === undefined) {
          this.warn(`${context}: unknown facet "${kind}"`);
        } else {
          result.push(facet);
        }
      }
    }
    return result;
  }
}

function facetOf(kind: string, value: string): Facet | undefined {
  if (!FACETS.has(kind)) {
    return undefined;
  }
  switch (kind) {
    case "minExclusive":
    case "minInclusive":
    case "maxExclusive":
    case "maxInclusive":
    case "pattern":
      return { kind, value };
    case "totalDigits":
    case "fractionDigits":
    case "length":
    case "minLength":
    case "maxLength":
      return { kind, value: Number(value) };
    case "whiteSpace":
      return value === "preserve" || value === "replace" || value === "collapse"
        ? { kind, value }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * A restriction of `base` by `facets`; patterns that must also match each
 * restrict it first, innermost first, since patterns of one restriction are
 * alternatives.
 */
function restrictionOf(
  base: string,
  facets: readonly Facet[],
  innerPatterns: readonly string[],
): SimpleTypeRestriction {
  let inner: SimpleTypeRestriction | undefined;
  for (const pattern of innerPatterns) {
    const facet: Facet = { kind: "pattern", value: pattern };
    inner =
      inner === undefined
        ? { kind: "restriction", base, facets: [facet] }
        : {
            kind: "restriction",
            simpleType: { kind: "simpleType", derivation: inner },
            facets: [facet],
          };
  }
  return inner === undefined
    ? { kind: "restriction", base, facets }
    : { kind: "restriction", simpleType: { kind: "simpleType", derivation: inner }, facets };
}

/** The built-in type for a plain scalar, or `undefined` when it needs a simple type of its own. */
function builtinOf(scalar: ScalarType): string | undefined {
  switch (scalar.kind) {
    case "string":
      return "string";
    case "number":
      return "double";
    case "boolean":
      return "boolean";
    default:
      return undefined;
  }
}

/** Identifies an attribute group. */
function groupKey(name: QName): string {
  return `${name.namespace ?? ""} ${name.local}`;
}

/** `{ [key]: value }`, or nothing when the value is `undefined`. */
function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  const result: Partial<Record<K, V>> = {};
  if (value !== undefined) {
    result[key] = value;
  }
  return result;
}

function pad(level: number): XmlNode {
  return createText(`\n${"  ".repeat(level)}`);
}

/** Indents element-only content, leaving elements with text as they are. */
function indent(xml: string, adapter: XmlAdapter): string {
  const [root] = adapter.parse(xml);
  const indentElement = (element: XmlElement, depth: number): XmlElement => {
    const children = getChildren(element);
    if (children.length === 0 || children.some(isXmlText)) {
      return element;
    }
    return createElement(getTagName(element), getAttributes(element), [
      ...children.flatMap((child) =>
        isXmlText(child) ? [child] : [pad(depth + 1), indentElement(child, depth + 1)],
      ),
      pad(depth),
    ]);
  };
  return adapter.serialize([indentElement(root, 0)]);
}

/**
 * Writes XML Schema documents for annotated TypeScript types, read with
 * `extractModel` from `@xmlez/xml-docs`.
 *
 * The `@xml*` tags give the elements and attributes, JSON Schema tags
 * (`@minimum`, `@pattern` …) refine their types, and `@xsd*` tags, as
 * `@xmlez/xsd-codegen` writes them with `roundTrip`, describe what
 * TypeScript cannot.
 *
 * @param model - The model `extractModel` returned.
 * @param options - The adapter that serializes the documents.
 * @returns One document per target namespace, and warnings about tags.
 */
export function generateXsd(model: DocumentModel, options: GenerateXsdOptions): GenerateXsdResult {
  const writer = new Writer(model);
  writer.run();
  const documents = writer.results(options.adapter);
  return { documents, diagnostics: writer.diagnostics };
}

/**
 * Reads annotated TypeScript files (or a tsconfig's files) with
 * `extractModelFromFiles` from `@xmlez/xml-docs` and writes schema documents
 * for them, as {@link generateXsd} does. Problems reading the files are
 * returned as error diagnostics.
 *
 * @example
 * ```ts
 * import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
 * import { generateXsdFromFiles } from "@xmlez/xsd";
 *
 * const { documents } = generateXsdFromFiles({
 *   files: ["src/library.ts"],
 *   adapter: fastXmlParserAdapter,
 * });
 * for (const { location, xml } of documents) {
 *   console.log(location, xml);
 * }
 * ```
 */
export function generateXsdFromFiles(
  options: ProgramOptions & GenerateXsdOptions,
): GenerateXsdResult {
  const { model, diagnostics } = extractModelFromFiles(options);
  if (diagnostics.length > 0) {
    return {
      documents: [],
      diagnostics: diagnostics.map((diagnostic) => ({
        severity: "error",
        location: `${diagnostic.file}:${diagnostic.line}:${diagnostic.column}`,
        message: diagnostic.message,
      })),
    };
  }
  return generateXsd(model, options);
}

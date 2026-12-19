import {
  XML_NAMESPACE,
  XSD_NAMESPACE,
  clarkName,
  loadSchemaSet,
  splitClarkName,
  formatAttributes,
  formatContent,
  parseAttributes,
  type AllParticle,
  type Attribute,
  type AttributeDeclaration,
  type ContentParticle,
  type AnyAttribute,
  type ComplexType,
  type Element,
  type GroupParticle,
  type LoadSchemaSetOptions,
  type NestedParticle,
  type SchemaDocument,
  type SchemaSet,
  type SimpleType,
  type TypeDefParticle,
} from "@xmlez/xsd";

import type { XmlNode } from "@xmlez/adapter";

import type { CodegenDiagnostic, CodegenOptions, CodegenResult, CodegenStyle } from "../types.js";
import {
  constraintTags,
  occursTags,
  sameFacets,
  valueFromJson,
  valueTag,
  xsdFromJson,
} from "./json-schema.js";
import { builtInInfo, expressionOf, restrict, type SimpleInfo } from "./simple.js";
import { documentationOf, jsDoc, pascalCase, propertyName } from "./text.js";

type PropTag = "kind" | "type" | "attribute" | "text" | "element" | "any" | "anyAttribute";

/** Print order of property kinds. */
const TAG_ORDER: readonly PropTag[] = [
  "kind",
  "type",
  "attribute",
  "text",
  "element",
  "any",
  "anyAttribute",
];

interface UnionMember {
  readonly type: string;
  readonly namespace: string | undefined;
  /** The member's element name. */
  readonly xmlName: string;
}

interface Prop {
  name: string;
  readonly tag: PropTag;
  /** The XML name, for attributes and (non-union) elements. */
  readonly xmlName?: string;
  type: string;
  optional: boolean;
  array: boolean;
  /** The namespace of an element. */
  readonly namespace?: string | undefined;
  /** For a union of elements. */
  members?: UnionMember[];
  /** For mixed content: text items are strings. */
  readonly text?: boolean;
  /** An element whose text is a space-separated list. */
  tokens?: boolean;
  readonly doc?: string | undefined;
  /** `@xsd*` tags, with `roundTrip`. */
  xsd?: readonly string[] | undefined;
  /** The simple type of an attribute's, text's or element's value. */
  simple?: SimpleValue | undefined;
  /** The `default` and `fixed` values the schema gives it. */
  readonly defaultValue?: string | undefined;
  readonly fixedValue?: string | undefined;
  /** How often an element occurs. */
  occurs?: Occurs | undefined;
}

interface ObjectDecl {
  readonly form: "object";
  readonly name: string;
  readonly order: number;
  readonly seq: number;
  doc?: string | undefined;
  root?: string;
  namespace?: string | undefined;
  extends?: string;
  props: Prop[];
  /** `@xsd*` tags, with `roundTrip`. */
  xsd?: readonly string[];
}

interface AliasDecl {
  readonly form: "alias";
  readonly name: string;
  readonly order: number;
  readonly seq: number;
  doc?: string | undefined;
  type: string;
  /** JSON Schema tags for the simple type's facets. */
  schema?: readonly string[];
  /** `@xsd*` tags, with `roundTrip`. */
  xsd?: readonly string[];
}

type Decl = ObjectDecl | AliasDecl;

interface Context {
  readonly document: SchemaDocument;
  /** Describes the component in diagnostics, e.g. `complexType "Book"`. */
  readonly label: string;
  /** Prefix for names of anonymous types. */
  readonly owner: string;
  readonly order: number;
}

interface Occurs {
  readonly min: number;
  readonly max: number;
}

const ANY_TYPE = "AnyType";

/**
 * Globals that generated code (these declarations, and the xml-docs parser
 * that imports them) refers to: a declaration must not shadow them.
 */
const GLOBAL_NAMES: readonly string[] = [
  "Array",
  "Boolean",
  "Date",
  "Error",
  "Iterable",
  "JSON",
  "Map",
  "Math",
  "NonNullable",
  "Number",
  "Object",
  "Partial",
  "Promise",
  "Readonly",
  "ReadonlyArray",
  "Record",
  "RegExp",
  "Set",
  "String",
  "Symbol",
];

/** A simple type a property's value has, for its JSON Schema tags. */
interface SimpleValue {
  readonly info: SimpleInfo;
  /** A named type's alias carries its facets; an inline or built-in type's go on the property. */
  readonly named: boolean;
}

/** A TypeScript type, and the simple type it stands for, if any. */
interface Typed {
  readonly type: string;
  readonly simple?: SimpleValue | undefined;
}

function occursOf(particle: {
  readonly minOccurs?: number;
  readonly maxOccurs?: number | "unbounded";
}): Occurs {
  return {
    min: particle.minOccurs ?? 1,
    max: particle.maxOccurs === "unbounded" ? Number.POSITIVE_INFINITY : (particle.maxOccurs ?? 1),
  };
}

function times(outer: Occurs, inner: Occurs): Occurs {
  return { min: outer.min * inner.min, max: outer.max * inner.max };
}

/** Identifies an attribute by namespace and name, for prohibitions. */
function attributeKey(namespace: string | undefined, xmlName: string): string {
  return clarkName(namespace, xmlName);
}

function sameAttribute(a: Prop, b: Prop): boolean {
  return a.tag === b.tag && a.xmlName === b.xmlName && a.namespace === b.namespace;
}

function typeExpression(prop: Prop): string {
  const single =
    prop.members === undefined
      ? prop.type
      : [
          ...(prop.text === true ? ["string"] : []),
          ...prop.members.map((member) => member.type),
        ].join(" | ");
  if (prop.tag === "anyAttribute") {
    return "Readonly<Record<string, string>>";
  }
  if (!prop.array) {
    return single;
  }
  return single.includes(" | ") ? `readonly (${single})[]` : `readonly ${single}[]`;
}

/**
 * The JSDoc tags of a property. `namespaces` maps namespace URIs to prefixes;
 * `typeNamespace` is the namespace of the declaring type, which xml-docs gives
 * to its elements unless a property says otherwise.
 */
function propTags(
  prop: Prop,
  typeNamespace: string | undefined,
  namespaces: ReadonlyMap<string, string>,
): string[] {
  const namespaceTag = (namespace: string | undefined): string =>
    namespace === undefined
      ? "@xmlNamespace"
      : `@xmlNamespace ${namespace} ${namespaces.get(namespace) ?? ""}`;
  if (prop.tag === "element" && prop.members === undefined && prop.namespace !== typeNamespace) {
    return [...propTags(prop, prop.namespace, namespaces), namespaceTag(prop.namespace)];
  }
  // Union members take their own type's namespace; members without one take the field's.
  if (
    prop.members !== undefined &&
    typeNamespace !== undefined &&
    prop.members.some((member) => member.namespace === undefined)
  ) {
    return [namespaceTag(undefined)];
  }
  switch (prop.tag) {
    case "kind":
      return ["@xmlKind"];
    case "type":
      return [
        prop.namespace === undefined
          ? "@xmlType"
          : `@xmlType ${prop.namespace} ${namespaces.get(prop.namespace) ?? ""}`,
      ];
    case "attribute":
      return [
        prop.xmlName === prop.name ? "@xmlAttribute" : `@xmlAttribute ${prop.xmlName ?? ""}`,
        ...(prop.namespace === undefined ? [] : [namespaceTag(prop.namespace)]),
      ];
    case "text":
      return ["@xmlText"];
    case "element":
      return [
        ...(prop.members !== undefined || prop.xmlName === prop.name
          ? []
          : [`@xmlElement ${prop.xmlName ?? ""}`]),
        ...(prop.tokens === true ? ["@xmlTokens"] : []),
      ];
    case "any":
      return ["@xmlAny"];
    case "anyAttribute":
      return ["@xmlAnyAttribute"];
  }
}

/** Whether a simple type is an enumeration of strings. */
function isEnum(info: SimpleInfo): boolean {
  return info.category === "string" && (info.literals?.length ?? 0) > 0;
}

/** The JSON Schema tags of a property: its element's occurrences, or its value's facets and default. */
function schemaTags(prop: Prop): string[] {
  if (prop.array) {
    return prop.occurs === undefined ? [] : occursTags(prop.occurs.min, prop.occurs.max);
  }
  const simple = prop.simple;
  if (simple === undefined) {
    return [];
  }
  return [
    ...(simple.named ? [] : constraintTags(simple.info)),
    ...(prop.defaultValue === undefined ? [] : valueTag("default", prop.defaultValue, simple.info)),
    ...(prop.fixedValue === undefined ? [] : valueTag("const", prop.fixedValue, simple.info)),
  ];
}

class Generator {
  readonly diagnostics: CodegenDiagnostic[] = [];
  private readonly decls: Decl[] = [];
  private readonly names = new Set<string>([ANY_TYPE, "XmlNode", ...GLOBAL_NAMES]);
  private readonly elementNames = new Map<string, string>();
  private readonly typeNames = new Map<string, string>();
  private readonly built = new Map<string, Decl>();
  private readonly anonymous = new Map<object, ObjectDecl>();
  /** Wrapper declarations of local elements in ordered unions, by element node. */
  private readonly wrappers = new Map<object, string>();
  /** Wrapper declarations that add `xsiType`, by type key and whether it is the default member. */
  private readonly typeWrappers = new Map<string, string>();
  /** Complex types derived directly from each complex type, by key. */
  private derivations: Map<string, string[]> | undefined;
  private readonly order = new Map<object, number>();
  private readonly prefixes = new Map<string, string>();
  private readonly simpleInfos = new Map<string, SimpleInfo>();
  private readonly warnedChoices = new Set<string>();
  /** Aliases for inline simple types, with `roundTrip`. */
  private readonly anonymousSimpleTypes = new Map<object, string>();
  /** Those aliases by name, with what their JSON Schema tags say. */
  private readonly anonymousAliases = new Map<
    string,
    {
      readonly node: SimpleType;
      readonly info: SimpleInfo;
      readonly document: SchemaDocument;
      readonly decl: AliasDecl;
    }
  >();
  private usesXmlNode = false;
  /** While above zero, diagnostics are suppressed (when re-reading inherited attributes). */
  private quiet = 0;

  constructor(
    private readonly set: SchemaSet,
    private readonly style: CodegenStyle,
    private readonly roundTrip: boolean,
    /** Whether to write tags for ts-json-schema-generator. */
    private readonly jsonSchema: boolean,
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
      this.typeNames.set(key, this.reserve(pascalCase(splitClarkName(key).local), "Type"));
    }
  }

  run(): string {
    const components = [...this.set.elements.values(), ...this.set.types.values()].toSorted(
      (a, b) => this.orderOf(a.node) - this.orderOf(b.node),
    );
    for (const { key, node } of components) {
      if (node.kind === "element") {
        if (
          node.abstract !== true &&
          this.isComplexElement(node, this.set.elements.get(key)?.document)
        ) {
          this.ensureElement(key);
        }
      } else {
        this.ensureType(key);
      }
    }
    if (this.roundTrip) {
      this.addAttributeGroups();
      this.addHolders();
    }
    return this.print();
  }

  // --- names and diagnostics ------------------------------------------------

  private reserve(base: string, suffix: string): string {
    let name = this.names.has(base) ? `${base}${suffix}` : base;
    for (let n = 2; this.names.has(name); n++) {
      name = `${base}${suffix}${n}`;
    }
    this.names.add(name);
    return name;
  }

  private warn(context: Context | SchemaDocument, message: string): void {
    if (this.quiet > 0) {
      return;
    }
    const document = "document" in context ? context.document : context;
    const text = "label" in context ? `${context.label}: ${message}` : message;
    this.diagnostics.push({ severity: "warning", location: document.location, message: text });
  }

  private orderOf(node: object): number {
    return this.order.get(node) ?? Number.MAX_SAFE_INTEGER;
  }

  private prefixFor(namespace: string, document: SchemaDocument): string {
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

  private addDecl<T extends Decl>(decl: T): T {
    this.decls.push(decl);
    return decl;
  }

  // --- types ----------------------------------------------------------------

  private ensureAnyType(): string {
    if (!this.built.has(ANY_TYPE)) {
      this.usesXmlNode = true;
      this.built.set(
        ANY_TYPE,
        this.addDecl<ObjectDecl>({
          seq: this.decls.length,
          form: "object",
          name: ANY_TYPE,
          order: Number.MAX_SAFE_INTEGER,
          ...this.wrapperXsd(),
          props: [
            { name: "content", tag: "any", type: "XmlNode", optional: true, array: true },
            {
              name: "otherAttributes",
              tag: "anyAttribute",
              type: "",
              optional: true,
              array: false,
            },
          ],
        }),
      );
    }
    return ANY_TYPE;
  }

  /** The TypeScript name for a named type, building its declaration once. */
  private ensureType(key: string): string {
    const name = this.typeNames.get(key) ?? ANY_TYPE;
    const component = this.set.types.get(key);
    if (component === undefined || this.built.has(key)) {
      return name;
    }
    const { node, document } = component;
    const context: Context = {
      document,
      label: `${node.kind} "${splitClarkName(key).local}"`,
      owner: name,
      order: this.orderOf(node),
    };
    if (node.kind === "simpleType") {
      const decl = this.addDecl<AliasDecl>({
        seq: this.decls.length,
        form: "alias",
        name,
        order: context.order,
        doc: documentationOf(node.annotation),
        type: "string",
      });
      this.built.set(key, decl);
      const info = this.simpleInfoOfKey(key, context);
      decl.type = expressionOf(info);
      decl.schema = constraintTags(info);
      if (this.roundTrip) {
        decl.xsd = this.simpleTypeXsd(key, node, document, info);
      }
      // A note for readers, left out when it would become schema documentation.
      if (node.derivation.kind === "list" && decl.doc === undefined && !this.roundTrip) {
        decl.doc = "A space-separated list.";
      }
      return name;
    }
    const decl = this.addDecl<ObjectDecl>({
      seq: this.decls.length,
      form: "object",
      name,
      order: context.order,
      doc: documentationOf(node.annotation),
      props: [],
    });
    this.built.set(key, decl);
    this.fillComplex(decl, node, context);
    if (this.roundTrip) {
      decl.xsd = [
        `@xsdComplexType ${this.qname(key, document)}`,
        ...this.complexXsd(node, context, decl.props),
      ];
    }
    return name;
  }

  private ensureAnonymous(node: ComplexType, hint: string, context: Context): string {
    const existing = this.anonymous.get(node);
    if (existing !== undefined) {
      return existing.name;
    }
    const name = this.reserve(hint, "Type");
    const decl = this.addDecl<ObjectDecl>({
      seq: this.decls.length,
      form: "object",
      name,
      order: context.order,
      doc: documentationOf(node.annotation),
      props: [],
    });
    this.anonymous.set(node, decl);
    this.fillComplex(decl, node, { ...context, owner: name });
    if (this.roundTrip) {
      decl.xsd = ["@xsdAnonymous", ...this.complexXsd(node, context, decl.props)];
    }
    return name;
  }

  /** Builds a type declaration and settles its namespace. */
  private fillComplex(decl: ObjectDecl, node: ComplexType, context: Context): void {
    const body = this.complexBody(node, context);
    decl.props = body.props;
    if (body.extends !== undefined) {
      decl.extends = body.extends;
    }
    // xml-docs puts elements in the namespace of the type that declares them;
    // the most common one becomes the type's, the others are tagged.
    const namespace = this.mostCommon(
      decl.props
        .filter((prop) => prop.tag === "element" && prop.members === undefined)
        .map((prop) => prop.namespace),
    );
    if (namespace !== undefined) {
      decl.namespace = namespace;
      this.prefixFor(namespace, context.document);
    }
  }

  /** The most common value; the first one wins a tie. */
  private mostCommon(values: readonly (string | undefined)[]): string | undefined {
    let best = values[0];
    let bestCount = 0;
    for (const value of values) {
      const count = values.filter((other) => other === value).length;
      if (count > bestCount) {
        best = value;
        bestCount = count;
      }
    }
    return best;
  }

  // --- elements -------------------------------------------------------------

  private isComplexElement(
    node: Element,
    document: SchemaDocument | undefined,
    depth = 0,
  ): boolean {
    if (node.typeDefinition !== undefined) {
      return node.typeDefinition.kind === "complexType";
    }
    if (document === undefined || depth > 16) {
      return false;
    }
    if (node.type !== undefined) {
      const key = this.set.resolveQName(node.type, document);
      if (key === undefined || key === `{${XSD_NAMESPACE}}anyType`) {
        // An unresolved type becomes AnyType, with a warning.
        return true;
      }
      const type = this.set.types.get(key);
      return type === undefined
        ? splitClarkName(key).namespace !== XSD_NAMESPACE
        : type.node.kind === "complexType";
    }
    const head = this.headOf(node, document);
    return head === undefined ? true : this.isComplexElement(head.node, head.document, depth + 1);
  }

  private headOf(node: Element, document: SchemaDocument) {
    const [qname] = node.substitutionGroup?.split(/\s+/).filter(Boolean) ?? [];
    const key = qname === undefined ? undefined : this.set.resolveQName(qname, document);
    return key === undefined ? undefined : this.set.elements.get(key);
  }

  /** The declaration for a global element: its kind, its root name and its content. */
  private ensureElement(key: string): string {
    const name =
      this.elementNames.get(key) ?? this.reserve(pascalCase(splitClarkName(key).local), "Element");
    const component = this.set.elements.get(key);
    const builtKey = `element ${key}`;
    if (component === undefined || this.built.has(builtKey)) {
      return name;
    }
    const { node, document } = component;
    const { namespace, local } = splitClarkName(key);
    const context: Context = {
      document,
      label: `element "${local}"`,
      owner: name,
      order: this.orderOf(node),
    };
    const decl = this.addDecl<ObjectDecl>({
      seq: this.decls.length,
      form: "object",
      name,
      order: context.order,
      doc: documentationOf(node.annotation),
      root: local,
      props: [
        { name: "kind", tag: "kind", type: JSON.stringify(local), optional: false, array: false },
      ],
    });
    if (namespace !== undefined) {
      decl.namespace = namespace;
      this.prefixFor(namespace, document);
    }
    this.built.set(builtKey, decl);

    const content = this.elementContent(node, context);
    if (content.extends !== undefined) {
      decl.extends = content.extends;
    }
    decl.props.push(...content.props);
    if (this.roundTrip) {
      decl.xsd = [
        `@xsdElement ${formatAttributes(this.elementEntries(node, document))}`.trimEnd(),
        ...(node.typeDefinition?.kind === "complexType"
          ? this.complexXsd(node.typeDefinition, context, decl.props)
          : []),
      ];
    }
    return name;
  }

  /** What a global element's declaration contains: a base type, or properties. */
  private elementContent(
    node: Element,
    context: Context,
    depth = 0,
  ): { extends?: string; props: Prop[] } {
    if (node.typeDefinition?.kind === "complexType") {
      return this.complexBody(node.typeDefinition, context);
    }
    // A substitution group member does not take its head's default.
    const values = depth === 0 ? node : undefined;
    if (node.typeDefinition?.kind === "simpleType") {
      const info = this.simpleInfoOfNode(node.typeDefinition, context);
      return {
        props: [
          this.textProp({ type: expressionOf(info), simple: { info, named: false } }, values),
        ],
      };
    }
    if (node.type !== undefined) {
      const type = this.typeReference(node.type, context);
      return type.complex
        ? { extends: type.name, props: [] }
        : { props: [this.textProp({ type: type.name, simple: type.simple }, values)] };
    }
    const head = this.headOf(node, context.document);
    if (head !== undefined && depth < 16) {
      return this.elementContent(head.node, { ...context, document: head.document }, depth + 1);
    }
    return { extends: this.ensureAnyType(), props: [] };
  }

  /** The TypeScript type of a QName type reference, and whether it is an object type. */
  private typeReference(
    qname: string,
    context: Context,
  ): { readonly name: string; readonly complex: boolean; readonly simple?: SimpleValue } {
    const key = this.set.resolveQName(qname, context.document);
    if (key !== undefined) {
      const { namespace, local } = splitClarkName(key);
      if (namespace === XSD_NAMESPACE) {
        const info = builtInInfo(local);
        return local === "anyType"
          ? { name: this.ensureAnyType(), complex: true }
          : { name: expressionOf(info), complex: false, simple: { info, named: false } };
      }
      const component = this.set.types.get(key);
      if (component !== undefined) {
        const name = this.ensureType(key);
        return component.node.kind === "complexType"
          ? { name, complex: true }
          : {
              name,
              complex: false,
              simple: { info: this.simpleInfoOfKey(key, context), named: true },
            };
      }
    }
    this.warn(context, `type "${qname}" could not be resolved; using ${ANY_TYPE}`);
    return { name: this.ensureAnyType(), complex: true };
  }

  /** The TypeScript type of a local or referenced element's value. */
  private elementValueType(node: Element, context: Context, hint: string): Typed {
    if (node.typeDefinition?.kind === "complexType") {
      const label = `${context.label} > element "${node.name ?? ""}"`;
      return { type: this.ensureAnonymous(node.typeDefinition, hint, { ...context, label }) };
    }
    if (node.typeDefinition?.kind === "simpleType") {
      const info = this.simpleInfoOfNode(node.typeDefinition, context);
      return { type: expressionOf(info), simple: { info, named: false } };
    }
    if (node.type !== undefined) {
      const type = this.typeReference(node.type, context);
      return { type: type.name, simple: type.simple };
    }
    const head = this.headOf(node, context.document);
    if (head !== undefined) {
      return this.elementValueType(head.node, { ...context, document: head.document }, hint);
    }
    return { type: this.ensureAnyType() };
  }

  // --- complex type content -------------------------------------------------

  private complexBody(node: ComplexType, context: Context): { extends?: string; props: Prop[] } {
    const props: Prop[] = [];
    let base: string | undefined;
    const content = node.content;
    if (content?.kind === "simpleContent") {
      const derivation = content.derivation;
      this.attributes(derivation.attributes, derivation.anyAttribute, context, props);
      const type = this.typeReference(derivation.base, context);
      if (type.complex) {
        base = type.name;
      } else {
        const info =
          derivation.kind === "restriction"
            ? restrict(this.simpleInfoOfRef(derivation.base, context), derivation.facets)
            : undefined;
        props.push({
          ...this.textProp(
            info === undefined
              ? { type: type.name, simple: type.simple }
              : { type: expressionOf(info), simple: { info, named: false } },
          ),
          ...(this.roundTrip
            ? {
                xsd: [
                  `@xsdAttributes ${formatAttributes([
                    ["type", this.qnameOf(derivation.base, context.document)],
                  ])}`,
                ],
              }
            : {}),
        });
      }
      return base === undefined ? { props } : { extends: base, props };
    }
    const mixed =
      node.mixed === true || (content?.kind === "complexContent" && content.mixed === true);
    const particle = content === undefined ? node.particle : content.derivation.particle;
    // Mixed content becomes one ordered list of text and elements, unless the
    // type extends another, whose own properties it could not merge with.
    const extendsType =
      content?.kind === "complexContent" &&
      content.derivation.kind === "extension" &&
      this.set.resolveQName(content.derivation.base, context.document) !==
        `{${XSD_NAMESPACE}}anyType`;
    const orderedMixed = mixed && particle !== undefined && !extendsType;
    if (mixed && particle !== undefined && extendsType) {
      this.warn(
        context,
        "mixed content in an extension is not supported; text between child elements is not modelled",
      );
    }
    if (content === undefined) {
      this.attributes(node.attributes, node.anyAttribute, context, props);
    } else {
      const derivation = content.derivation;
      const key = this.set.resolveQName(derivation.base, context.document);
      const isAnyType = key === `{${XSD_NAMESPACE}}anyType`;
      if (derivation.kind === "extension") {
        if (!isAnyType) {
          base = this.typeReference(derivation.base, context).name;
        }
        this.attributes(derivation.attributes, derivation.anyAttribute, context, props);
      } else {
        const prohibited = this.attributes(
          derivation.attributes,
          derivation.anyAttribute,
          context,
          props,
        );
        if (!isAnyType && key !== undefined) {
          for (const inherited of this.inheritedAttributes(key)) {
            if (
              !prohibited.has(attributeKey(inherited.namespace, inherited.xmlName ?? "")) &&
              !props.some((prop) => sameAttribute(prop, inherited))
            ) {
              this.addProp(props, { ...inherited });
            }
          }
        }
      }
    }
    if (mixed && particle === undefined) {
      props.push({ ...this.textProp({ type: "string" }), optional: true });
    }
    if (orderedMixed) {
      const members = this.allMembers(particle, context, props, new Set());
      if (members.length > 0) {
        this.addProp(props, {
          name: "content",
          tag: "element",
          type: "",
          members,
          text: true,
          optional: true,
          array: true,
        });
      }
    } else if (particle !== undefined) {
      this.particle(particle, { min: 1, max: 1 }, context, props, new Set());
    }
    return base === undefined ? { props } : { extends: base, props };
  }

  /** All attributes of a named complex type, inherited ones included, without diagnostics. */
  private inheritedAttributes(key: string, depth = 0): Prop[] {
    const component = this.set.types.get(key);
    if (component?.node.kind !== "complexType" || depth > 16) {
      return [];
    }
    const { node, document } = component;
    const context: Context = { document, label: "", owner: "", order: 0 };
    const props: Prop[] = [];
    const derivation = node.content?.derivation;
    this.quiet++;
    try {
      this.attributes(
        derivation?.attributes ?? node.attributes,
        derivation?.anyAttribute ?? node.anyAttribute,
        context,
        props,
      );
    } finally {
      this.quiet--;
    }
    const baseKey =
      derivation === undefined ? undefined : this.set.resolveQName(derivation.base, document);
    if (baseKey !== undefined) {
      for (const inherited of this.inheritedAttributes(baseKey, depth + 1)) {
        if (!props.some((prop) => sameAttribute(prop, inherited))) {
          props.push(inherited);
        }
      }
    }
    return props;
  }

  /** Adds attribute properties; returns the names of prohibited attributes. */
  private attributes(
    declarations: readonly AttributeDeclaration[] | undefined,
    anyAttribute: AnyAttribute | undefined,
    context: Context,
    props: Prop[],
    seen: Set<string> = new Set(),
    outerGroup?: string,
  ): Set<string> {
    const prohibited = new Set<string>();
    for (const declaration of declarations ?? []) {
      if (declaration.kind === "attributeGroup") {
        const key =
          declaration.ref === undefined
            ? undefined
            : this.set.resolveQName(declaration.ref, context.document);
        const group = key === undefined ? undefined : this.set.attributeGroups.get(key);
        if (key === undefined || group === undefined) {
          this.warn(
            context,
            `attribute group "${declaration.ref ?? ""}" could not be resolved and is omitted`,
          );
          continue;
        }
        if (!seen.has(key)) {
          const inner = this.attributes(
            group.node.attributes,
            group.node.anyAttribute,
            { ...context, document: group.document },
            props,
            new Set([...seen, key]),
            outerGroup ?? key,
          );
          for (const name of inner) {
            prohibited.add(name);
          }
        }
        continue;
      }
      let local: string;
      let namespace: string | undefined;
      let typed: Typed = { type: "string" };
      let doc = documentationOf(declaration.annotation);
      // A reference without a value of its own takes the global attribute's.
      let values: { readonly default?: string; readonly fixed?: string } = declaration;
      if (declaration.ref !== undefined) {
        const key = this.set.resolveQName(declaration.ref, context.document);
        const global = key === undefined ? undefined : this.set.attributes.get(key);
        ({ namespace, local } = splitClarkName(key ?? declaration.ref));
        if (global !== undefined) {
          typed = this.attributeType(global.node.type, global.node.simpleType, {
            ...context,
            document: global.document,
          });
          doc ??= documentationOf(global.node.annotation);
          if (declaration.default === undefined && declaration.fixed === undefined) {
            values = global.node;
          }
        } else if (namespace !== XML_NAMESPACE) {
          this.warn(context, `attribute "${declaration.ref}" could not be resolved and is omitted`);
          continue;
        }
      } else {
        local = declaration.name ?? "";
        const form = declaration.form ?? context.document.schema.attributeFormDefault;
        namespace = form === "qualified" ? context.document.targetNamespace : undefined;
        typed = this.attributeType(declaration.type, declaration.simpleType, context);
      }
      // xml:* attributes keep their fixed prefix; others are matched by namespace.
      const xmlName = namespace === XML_NAMESPACE ? `xml:${local}` : local;
      const attributeNamespace = namespace === XML_NAMESPACE ? undefined : namespace;
      if (declaration.use === "prohibited") {
        prohibited.add(attributeKey(attributeNamespace, xmlName));
        continue;
      }
      if (attributeNamespace !== undefined) {
        this.prefixFor(attributeNamespace, context.document);
      }
      this.addProp(props, {
        name: propertyName(local),
        tag: "attribute",
        xmlName,
        namespace: attributeNamespace,
        type: typed.type,
        simple: typed.simple,
        defaultValue: values.default,
        fixedValue: values.fixed,
        optional: declaration.use !== "required",
        array: false,
        doc,
        xsd: this.attributeXsd(declaration, outerGroup, context),
      });
    }
    if (anyAttribute !== undefined && !props.some((prop) => prop.tag === "anyAttribute")) {
      this.addProp(props, {
        name: "otherAttributes",
        tag: "anyAttribute",
        type: "",
        optional: true,
        array: false,
        xsd: !this.roundTrip
          ? undefined
          : outerGroup !== undefined
            ? [`@xsdAttributeGroup ${this.qname(outerGroup, context.document)}`]
            : [
                `@xsdAttributes ${formatAttributes([
                  ...(anyAttribute.namespace === undefined
                    ? []
                    : [["namespace", anyAttribute.namespace] as const]),
                  ["processContents", anyAttribute.processContents ?? "strict"],
                ])}`,
              ],
      });
    }
    return prohibited;
  }

  private attributeType(
    type: string | undefined,
    simpleType: SimpleType | undefined,
    context: Context,
  ): Typed {
    if (simpleType !== undefined) {
      const info = this.simpleInfoOfNode(simpleType, context);
      return { type: expressionOf(info), simple: { info, named: false } };
    }
    if (type === undefined) {
      return { type: "string", simple: { info: { category: "string" }, named: false } };
    }
    const reference = this.typeReference(type, context);
    return { type: reference.name, simple: reference.simple };
  }

  private particle(
    particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
    outer: Occurs,
    context: Context,
    props: Prop[],
    groups: ReadonlySet<string>,
  ): void {
    const occurs = times(outer, occursOf(particle));
    switch (particle.kind) {
      case "sequence":
      case "all":
        for (const child of particle.particles) {
          this.particle(child, occurs, context, props, groups);
        }
        break;
      case "choice": {
        if (occurs.max > 1 && particle.particles.length > 1) {
          const members = this.choiceMembers(particle, context, groups);
          if (members !== undefined && !this.conflicts(members, props)) {
            if (members.length > 0) {
              this.addProp(props, {
                name: "items",
                tag: "element",
                type: "",
                members,
                optional: occurs.min === 0,
                array: true,
              });
            }
            break;
          }
          if (!this.warnedChoices.has(context.label)) {
            this.warnedChoices.add(context.label);
            const withSequence = particle.particles.some((child) => child.kind === "sequence");
            this.warn(
              context,
              `the order of elements in a repeated choice${withSequence ? " with a sequence" : ""} is not kept`,
            );
          }
        }
        for (const child of particle.particles) {
          this.particle(child, { min: 0, max: occurs.max }, context, props, groups);
        }
        break;
      }
      case "group": {
        const key =
          particle.ref === undefined
            ? undefined
            : this.set.resolveQName(particle.ref, context.document);
        const group = key === undefined ? undefined : this.set.groups.get(key);
        if (key === undefined || group === undefined) {
          this.warn(context, `group "${particle.ref ?? ""}" could not be resolved and is omitted`);
        } else if (!groups.has(key) && group.node.particle !== undefined) {
          this.particle(
            group.node.particle,
            occurs,
            { ...context, document: group.document },
            props,
            new Set([...groups, key]),
          );
        }
        break;
      }
      case "element":
        this.elementParticle(particle, occurs, context, props);
        break;
      case "any":
        if (!props.some((prop) => prop.tag === "any")) {
          this.usesXmlNode = true;
          this.addProp(props, {
            name: "content",
            tag: "any",
            type: "XmlNode",
            optional: true,
            array: true,
          });
        }
        break;
    }
  }

  private elementParticle(node: Element, occurs: Occurs, context: Context, props: Prop[]): void {
    const shape = { optional: occurs.min === 0, array: occurs.max > 1 };
    const doc = documentationOf(node.annotation);
    if (node.ref === undefined) {
      const local = node.name ?? "";
      const form = node.form ?? context.document.schema.elementFormDefault;
      const namespace = form === "qualified" ? context.document.targetNamespace : undefined;
      if (namespace !== undefined) {
        this.prefixFor(namespace, context.document);
      }
      this.addProp(props, {
        name: propertyName(local),
        tag: "element",
        xmlName: local,
        namespace,
        ...(this.typedUnion(node, context) ??
          this.listAware(
            node,
            context,
            shape.array,
            this.elementValueType(node, context, `${context.owner}${pascalCase(local)}`),
          )),
        ...shape,
        occurs,
        defaultValue: node.default,
        fixedValue: node.fixed,
        doc,
        xsd: this.localElementXsd(node, context),
      });
      return;
    }
    const key = this.set.resolveQName(node.ref, context.document);
    const global = key === undefined ? undefined : this.set.elements.get(key);
    if (key === undefined || global === undefined) {
      this.warn(context, `element "${node.ref}" could not be resolved and is omitted`);
      return;
    }
    const members = [key, ...(this.set.substitutionGroups.get(key) ?? [])].filter(
      (member) => this.set.elements.get(member)?.node.abstract !== true,
    );
    const { namespace, local } = splitClarkName(key);
    if (members.length === 0) {
      return;
    }
    if (namespace !== undefined) {
      this.prefixFor(namespace, context.document);
    }
    if (members.length === 1 && members[0] === key) {
      const globalContext = { ...context, document: global.document };
      this.addProp(props, {
        name: propertyName(local),
        tag: "element",
        xmlName: local,
        namespace,
        ...(global.node.typeDefinition?.kind === "complexType"
          ? { type: this.ensureElement(key) }
          : this.listAware(
              global.node,
              globalContext,
              shape.array,
              this.elementValueType(global.node, globalContext, pascalCase(local)),
            )),
        ...shape,
        occurs,
        defaultValue: global.node.default,
        fixedValue: global.node.fixed,
        doc: doc ?? documentationOf(global.node.annotation),
      });
      return;
    }
    this.addProp(props, {
      name: propertyName(local),
      tag: "element",
      type: "",
      members: members.map((member) => {
        const name = splitClarkName(member);
        return { type: this.ensureElement(member), namespace: name.namespace, xmlName: name.local };
      }),
      ...shape,
      occurs,
      doc,
    });
  }

  /**
   * The members of an ordered union for a choice whose branches are all
   * elements (or choices of elements); `undefined` when a branch is not.
   */
  private choiceMembers(
    particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
    context: Context,
    groups: ReadonlySet<string>,
  ): UnionMember[] | undefined {
    switch (particle.kind) {
      case "element":
        return this.elementMembers(particle, context);
      case "choice": {
        const members: UnionMember[] = [];
        for (const child of particle.particles) {
          const inner = this.choiceMembers(child, context, groups);
          if (inner === undefined) {
            return undefined;
          }
          members.push(...inner.filter((member) => !this.hasMember(members, member)));
        }
        return members;
      }
      case "group": {
        const key =
          particle.ref === undefined
            ? undefined
            : this.set.resolveQName(particle.ref, context.document);
        const group = key === undefined ? undefined : this.set.groups.get(key);
        if (key === undefined || group?.node.particle === undefined || groups.has(key)) {
          return undefined;
        }
        return this.choiceMembers(
          group.node.particle,
          { ...context, document: group.document },
          new Set([...groups, key]),
        );
      }
      default:
        return undefined;
    }
  }

  /** The members for every element anywhere in a content model (mixed content). */
  private allMembers(
    particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
    context: Context,
    props: Prop[],
    groups: ReadonlySet<string>,
  ): UnionMember[] {
    switch (particle.kind) {
      case "element":
        return this.elementMembers(particle, context);
      case "sequence":
      case "choice":
      case "all": {
        const members: UnionMember[] = [];
        for (const child of particle.particles) {
          for (const member of this.allMembers(child, context, props, groups)) {
            if (!this.hasMember(members, member)) {
              members.push(member);
            }
          }
        }
        return members;
      }
      case "group": {
        const key =
          particle.ref === undefined
            ? undefined
            : this.set.resolveQName(particle.ref, context.document);
        const group = key === undefined ? undefined : this.set.groups.get(key);
        if (key === undefined || group === undefined) {
          this.warn(context, `group "${particle.ref ?? ""}" could not be resolved and is omitted`);
          return [];
        }
        return group.node.particle === undefined || groups.has(key)
          ? []
          : this.allMembers(
              group.node.particle,
              { ...context, document: group.document },
              props,
              new Set([...groups, key]),
            );
      }
      case "any":
        this.particle(particle, { min: 0, max: Number.POSITIVE_INFINITY }, context, props, groups);
        return [];
    }
  }

  /** Union members for one element particle: a local element's wrapper, or a global element and its substitutes. */
  private elementMembers(node: Element, context: Context): UnionMember[] {
    if (node.ref === undefined) {
      const local = node.name ?? "";
      const form = node.form ?? context.document.schema.elementFormDefault;
      const namespace = form === "qualified" ? context.document.targetNamespace : undefined;
      return [{ type: this.ensureWrapper(node, namespace, context), namespace, xmlName: local }];
    }
    const key = this.set.resolveQName(node.ref, context.document);
    if (key === undefined || !this.set.elements.has(key)) {
      this.warn(context, `element "${node.ref}" could not be resolved and is omitted`);
      return [];
    }
    return [key, ...(this.set.substitutionGroups.get(key) ?? [])]
      .filter((member) => this.set.elements.get(member)?.node.abstract !== true)
      .map((member) => {
        const { namespace, local } = splitClarkName(member);
        return { type: this.ensureElement(member), namespace, xmlName: local };
      });
  }

  private hasMember(members: readonly UnionMember[], member: UnionMember): boolean {
    return members.some(
      (other) => other.xmlName === member.xmlName && other.namespace === member.namespace,
    );
  }

  /** Whether any member's element is already read by another property. */
  private conflicts(members: readonly UnionMember[], props: readonly Prop[]): boolean {
    return props.some(
      (prop) =>
        prop.tag === "element" &&
        (prop.members === undefined
          ? members.some(
              (member) => member.xmlName === prop.xmlName && member.namespace === prop.namespace,
            )
          : prop.members.some((member) => this.hasMember(members, member))),
    );
  }

  /** A declaration for a local element in an ordered union: its content plus `kind`. */
  private ensureWrapper(node: Element, namespace: string | undefined, context: Context): string {
    const existing = this.wrappers.get(node);
    if (existing !== undefined) {
      return existing;
    }
    const local = node.name ?? "";
    const name = this.reserve(`${context.owner}${pascalCase(local)}`, "Element");
    this.wrappers.set(node, name);
    const decl = this.addDecl<ObjectDecl>({
      seq: this.decls.length,
      form: "object",
      name,
      order: context.order,
      doc: documentationOf(node.annotation),
      props: [
        { name: "kind", tag: "kind", type: JSON.stringify(local), optional: false, array: false },
      ],
      ...this.wrapperXsd(),
    });
    if (namespace !== undefined) {
      decl.namespace = namespace;
      this.prefixFor(namespace, context.document);
    }
    const content = this.elementContent(node, {
      ...context,
      label: `${context.label} > element "${local}"`,
      owner: name,
    });
    if (content.extends !== undefined) {
      decl.extends = content.extends;
    }
    decl.props.push(...content.props);
    return name;
  }

  /**
   * For an element of a named complex type that other types derive from: a
   * union that `xsi:type` chooses from, the declared type (unless abstract)
   * being the default.
   */
  private typedUnion(node: Element, context: Context): { readonly type: string } | undefined {
    if (node.type === undefined || node.typeDefinition !== undefined) {
      return undefined;
    }
    const key = this.set.resolveQName(node.type, context.document);
    const component = key === undefined ? undefined : this.set.types.get(key);
    if (key === undefined || component?.node.kind !== "complexType") {
      return undefined;
    }
    const derived = this.derivedFrom(key);
    if (derived.length === 0) {
      return undefined;
    }
    const concrete = (member: string): boolean => {
      const type = this.set.types.get(member)?.node;
      return type?.kind === "complexType" && type.abstract !== true;
    };
    const members = [
      ...(concrete(key) ? [this.typeWrapper(key, true)] : []),
      ...derived.filter(concrete).map((member) => this.typeWrapper(member, false)),
    ];
    return members.length === 0 ? undefined : { type: members.join(" | ") };
  }

  /** Every complex type derived from `key`, directly or not, in schema order. */
  private derivedFrom(key: string): string[] {
    if (this.derivations === undefined) {
      this.derivations = new Map();
      for (const component of this.set.types.values()) {
        const derivation =
          component.node.kind === "complexType" ? component.node.content?.derivation : undefined;
        const base =
          derivation === undefined
            ? undefined
            : this.set.resolveQName(derivation.base, component.document);
        if (base !== undefined && base !== component.key) {
          this.derivations.set(base, [...(this.derivations.get(base) ?? []), component.key]);
        }
      }
    }
    const found: string[] = [];
    const queue = [key];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      for (const child of this.derivations.get(next) ?? []) {
        if (child !== key && !found.includes(child)) {
          found.push(child);
          queue.push(child);
        }
      }
    }
    return found;
  }

  /** A declaration extending the type with its `@xmlType`: optional for the default member. */
  private typeWrapper(key: string, isDefault: boolean): string {
    const cacheKey = `${isDefault ? "default" : "typed"} ${key}`;
    const existing = this.typeWrappers.get(cacheKey);
    if (existing !== undefined) {
      return existing;
    }
    const typeName = this.ensureType(key);
    const name = this.reserve(`${typeName}${isDefault ? "Default" : "Typed"}`, "Type");
    this.typeWrappers.set(cacheKey, name);
    const { namespace, local } = splitClarkName(key);
    const component = this.set.types.get(key);
    if (namespace !== undefined && component !== undefined) {
      this.prefixFor(namespace, component.document);
    }
    this.addDecl<ObjectDecl>({
      seq: this.decls.length,
      form: "object",
      name,
      order: component === undefined ? 0 : this.orderOf(component.node),
      extends: typeName,
      ...this.wrapperXsd(),
      props: [
        {
          name: "xsiType",
          tag: "type",
          type: JSON.stringify(local),
          namespace,
          optional: isDefault,
          array: false,
        },
      ],
    });
    return name;
  }

  /**
   * The type of an element property, marked as a list when the element's
   * value is one. Repeated lists would be arrays of arrays, which xml-docs
   * does not read: each is then one string.
   */
  private listAware(
    node: Element,
    context: Context,
    repeated: boolean,
    typed: Typed,
  ): Typed & { readonly tokens?: boolean } {
    if (!this.hasListValue(node, context, 0)) {
      return typed;
    }
    if (repeated) {
      this.warn(
        context,
        `element "${node.name ?? node.ref ?? ""}" repeats and has a list value; each is read as one string`,
      );
      return { type: "string" };
    }
    return { ...typed, tokens: true };
  }

  private hasListValue(node: Element, context: Context, depth: number): boolean {
    if (node.typeDefinition !== undefined) {
      return (
        node.typeDefinition.kind === "simpleType" &&
        this.simpleInfoOfNode(node.typeDefinition, context).list === true
      );
    }
    if (node.type !== undefined) {
      const key = this.set.resolveQName(node.type, context.document);
      if (key === undefined) {
        return false;
      }
      const { namespace, local } = splitClarkName(key);
      if (namespace === XSD_NAMESPACE) {
        return builtInInfo(local).list === true;
      }
      return (
        this.set.types.get(key)?.node.kind === "simpleType" &&
        this.simpleInfoOfKey(key, context).list === true
      );
    }
    const head = depth > 16 ? undefined : this.headOf(node, context.document);
    return (
      head !== undefined &&
      this.hasListValue(head.node, { ...context, document: head.document }, depth + 1)
    );
  }

  private textProp(
    typed: Typed,
    values?: { readonly default?: string; readonly fixed?: string },
  ): Prop {
    return {
      name: "value",
      tag: "text",
      type: typed.type,
      simple: typed.simple,
      defaultValue: values?.default,
      fixedValue: values?.fixed,
      optional: false,
      array: false,
    };
  }

  private addProp(props: Prop[], prop: Prop): void {
    if (prop.tag === "element" && prop.members === undefined) {
      const same = props.find(
        (other) =>
          other.tag === "element" &&
          other.members === undefined &&
          other.xmlName === prop.xmlName &&
          other.namespace === prop.namespace,
      );
      if (same !== undefined) {
        same.array = true;
        same.optional &&= prop.optional;
        same.occurs =
          same.occurs === undefined || prop.occurs === undefined
            ? undefined
            : { min: same.occurs.min + prop.occurs.min, max: same.occurs.max + prop.occurs.max };
        if (same.tokens === true) {
          // Repeated lists would be arrays of arrays: read each as one string.
          same.tokens = false;
          same.type = "string";
          same.simple = undefined;
        }
        return;
      }
    }
    const suffix = {
      kind: "Value",
      type: "Type",
      attribute: "Attribute",
      text: "Text",
      element: "Element",
      any: "Nodes",
      anyAttribute: "Attributes",
    }[prop.tag];
    const base = prop.name === "kind" && prop.tag !== "kind" ? "kindValue" : prop.name;
    let name = props.some((other) => other.name === base) ? `${base}${suffix}` : base;
    for (let n = 2; props.some((other) => other.name === name); n++) {
      name = `${base}${suffix}${n}`;
    }
    prop.name = name;
    props.push(prop);
  }

  // --- simple types ---------------------------------------------------------

  private simpleInfoOfKey(key: string, context: Context): SimpleInfo {
    const cached = this.simpleInfos.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const component = this.set.types.get(key);
    if (component?.node.kind !== "simpleType") {
      return { category: "string" };
    }
    this.simpleInfos.set(key, { category: "string" });
    const info = this.simpleInfoOfNode(component.node, {
      ...context,
      document: component.document,
    });
    this.simpleInfos.set(key, info);
    return info;
  }

  private simpleInfoOfRef(qname: string, context: Context): SimpleInfo {
    const key = this.set.resolveQName(qname, context.document);
    if (key === undefined) {
      return { category: "string" };
    }
    const { namespace, local } = splitClarkName(key);
    return namespace === XSD_NAMESPACE ? builtInInfo(local) : this.simpleInfoOfKey(key, context);
  }

  private simpleInfoOfNode(node: SimpleType, context: Context): SimpleInfo {
    const derivation = node.derivation;
    switch (derivation.kind) {
      case "restriction": {
        const base =
          derivation.base !== undefined
            ? this.simpleInfoOfRef(derivation.base, context)
            : derivation.simpleType !== undefined
              ? this.simpleInfoOfNode(derivation.simpleType, context)
              : { category: "string" as const };
        return restrict(base, derivation.facets);
      }
      case "list": {
        const item =
          derivation.itemType !== undefined
            ? this.simpleInfoOfRef(derivation.itemType, context)
            : derivation.simpleType !== undefined
              ? this.simpleInfoOfNode(derivation.simpleType, context)
              : { category: "string" as const };
        return item.list === true ? { category: "string", list: true } : { ...item, list: true };
      }
      case "union": {
        const members = [
          ...(derivation.memberTypes?.split(/\s+/).filter(Boolean) ?? []).map((qname) =>
            this.simpleInfoOfRef(qname, context),
          ),
          ...(derivation.simpleTypes ?? []).map((member) => this.simpleInfoOfNode(member, context)),
        ];
        const literals = [...new Set(members.flatMap((member) => member.literals ?? []))];
        if (members.some((member) => member.list === true)) {
          return { category: "string" };
        }
        if (members.length > 0 && members.every(isEnum)) {
          return { category: "string", literals };
        }
        if (
          members.some((member) => member.category === "number") &&
          members.every((member) => member.category === "number" || isEnum(member))
        ) {
          return literals.length === 0 ? { category: "number" } : { category: "number", literals };
        }
        if (members.length > 0 && members.every((member) => member.category === "boolean")) {
          return { category: "boolean" };
        }
        return { category: "string" };
      }
    }
  }

  // --- round trip -------------------------------------------------------------

  /** A QName for a Clark name, in the prefixes the `@xsd*` tags use. */
  private qname(key: string, document: SchemaDocument): string {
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
  private qnameOf(qname: string, document: SchemaDocument): string {
    const key = this.set.resolveQName(qname, document);
    return key === undefined ? qname : this.qname(key, document);
  }

  private wrapperXsd(): { xsd?: readonly string[] } {
    return this.roundTrip ? { xsd: ["@xsdWrapper"] } : {};
  }

  /** The attributes of an element as the tags write them; `global` adds those only global elements have. */
  private elementEntries(
    node: Element,
    document: SchemaDocument,
    global = true,
    owner = "",
  ): [string, string][] {
    const entries: [string, string][] = [];
    const add = (key: string, value: string | boolean | undefined): void => {
      if (value !== undefined) {
        entries.push([key, String(value)]);
      }
    };
    if (node.type !== undefined) {
      add("type", this.qnameOf(node.type, document));
    } else if (node.typeDefinition === undefined) {
      add("type", "");
    } else if (node.typeDefinition.kind === "simpleType") {
      add(
        "simpleType",
        this.anonymousSimpleType(
          node.typeDefinition,
          document,
          `${owner}${pascalCase(node.name ?? "")}SimpleType`,
        ),
      );
    }
    if (global) {
      add(
        "substitutionGroup",
        node.substitutionGroup
          ?.split(/\s+/)
          .filter(Boolean)
          .map((qname) => this.qnameOf(qname, document))
          .join(" "),
      );
    }
    add("default", node.default);
    add("fixed", node.fixed);
    add("nillable", node.nillable);
    if (global) {
      add("abstract", node.abstract);
      add("final", node.final);
    }
    add("block", node.block);
    return entries;
  }

  private localElementXsd(node: Element, context: Context): string[] | undefined {
    if (!this.roundTrip) {
      return undefined;
    }
    const entries = this.elementEntries(node, context.document, false, context.owner);
    if (node.form !== undefined) {
      entries.push(["form", node.form]);
    }
    return entries.length === 0 ? [] : [`@xsdAttributes ${formatAttributes(entries)}`];
  }

  private globalAttributeEntries(node: Attribute, document: SchemaDocument): [string, string][] {
    const entries: [string, string][] = [];
    if (node.simpleType !== undefined) {
      entries.push([
        "simpleType",
        this.anonymousSimpleType(
          node.simpleType,
          document,
          `${pascalCase(node.name ?? "")}SimpleType`,
        ),
      ]);
    } else if (node.type !== undefined) {
      entries.push(["type", this.qnameOf(node.type, document)]);
    }
    for (const key of ["default", "fixed"] as const) {
      const value = node[key];
      if (value !== undefined) {
        entries.push([key, value]);
      }
    }
    return entries;
  }

  private attributeXsd(
    declaration: Attribute,
    group: string | undefined,
    context: Context,
  ): string[] | undefined {
    if (!this.roundTrip) {
      return undefined;
    }
    const entries: [string, string][] = [];
    if (declaration.ref !== undefined) {
      entries.push(["ref", this.qnameOf(declaration.ref, context.document)]);
    } else if (declaration.simpleType === undefined) {
      entries.push([
        "type",
        declaration.type === undefined ? "" : this.qnameOf(declaration.type, context.document),
      ]);
    } else {
      entries.push([
        "simpleType",
        this.anonymousSimpleType(
          declaration.simpleType,
          context.document,
          `${context.owner}${pascalCase(declaration.name ?? "")}SimpleType`,
        ),
      ]);
    }
    for (const key of ["default", "fixed", "form"] as const) {
      const value = declaration[key];
      if (value !== undefined) {
        entries.push([key, value]);
      }
    }
    return [
      ...(entries.length === 0 ? [] : [`@xsdAttributes ${formatAttributes(entries)}`]),
      ...(group === undefined ? [] : [`@xsdAttributeGroup ${this.qname(group, context.document)}`]),
    ];
  }

  /** The tags of a complex type: its attributes, derivation by restriction and content model. */
  private complexXsd(node: ComplexType, context: Context, props: readonly Prop[]): string[] {
    const content = node.content;
    const entries: [string, string][] = [];
    if (node.abstract !== undefined) {
      entries.push(["abstract", String(node.abstract)]);
    }
    for (const key of ["final", "block"] as const) {
      const value = node[key];
      if (value !== undefined) {
        entries.push([key, value]);
      }
    }
    const mixed = node.mixed ?? (content?.kind === "complexContent" ? content.mixed : undefined);
    if (mixed !== undefined) {
      entries.push(["mixed", String(mixed)]);
    }
    const tags = entries.length === 0 ? [] : [`@xsdAttributes ${formatAttributes(entries)}`];
    if (content?.kind === "complexContent" && content.derivation.kind === "restriction") {
      tags.push(`@xsdRestriction ${this.qnameOf(content.derivation.base, context.document)}`);
    }
    const particle =
      content === undefined
        ? node.particle
        : content.kind === "complexContent"
          ? content.derivation.particle
          : undefined;
    if (particle !== undefined) {
      tags.push(
        `@xsdContent ${formatContent(this.contentOf(particle, context, props, new Set()))}`,
      );
    }
    return tags;
  }

  /** A content model in the `@xsdContent` grammar; local elements name their properties. */
  private contentOf(
    particle: TypeDefParticle | GroupParticle | NestedParticle | AllParticle,
    context: Context,
    props: readonly Prop[],
    groups: ReadonlySet<string>,
  ): ContentParticle {
    const occurs = {
      min: particle.minOccurs ?? 1,
      max: particle.maxOccurs === "unbounded" ? undefined : (particle.maxOccurs ?? 1),
    };
    switch (particle.kind) {
      case "sequence":
      case "choice":
      case "all":
        return {
          kind: particle.kind,
          occurs,
          doc: documentationOf(particle.annotation),
          particles: particle.particles.map((child) =>
            this.contentOf(child, context, props, groups),
          ),
        };
      case "element": {
        if (particle.ref !== undefined) {
          return { kind: "ref", name: this.qnameOf(particle.ref, context.document), occurs };
        }
        const prop = props.find(
          (candidate) =>
            candidate.tag === "element" &&
            candidate.members === undefined &&
            candidate.xmlName === particle.name,
        );
        if (prop !== undefined) {
          return { kind: "element", property: prop.name, attributes: new Map(), occurs };
        }
        // An element inside an ordered union (mixed content, repeated
        // choices) has no property: the content model describes it.
        if (particle.typeDefinition?.kind === "complexType") {
          this.warn(
            context,
            `element "${particle.name ?? ""}" has an anonymous type and no property of its own; its type cannot be written back`,
          );
        }
        const doc = documentationOf(particle.annotation);
        return {
          kind: "element",
          property: particle.name ?? "",
          attributes: new Map([
            ...this.elementEntries(particle, context.document, false, context.owner),
            ...(particle.form === undefined ? [] : [["form", particle.form] as const]),
            ...(doc === undefined ? [] : [["doc", doc] as const]),
          ]),
          occurs,
        };
      }
      case "group": {
        // Groups are written inline: their content, with the reference's occurrences.
        const key =
          particle.ref === undefined
            ? undefined
            : this.set.resolveQName(particle.ref, context.document);
        const group = key === undefined ? undefined : this.set.groups.get(key);
        const inner =
          key === undefined || group?.node.particle === undefined || groups.has(key)
            ? []
            : [
                this.contentOf(
                  group.node.particle,
                  { ...context, document: group.document },
                  props,
                  new Set([...groups, key]),
                ),
              ];
        return { kind: "sequence", occurs, doc: undefined, particles: inner };
      }
      case "any":
        return {
          kind: "any",
          attributes: new Map([
            ...(particle.namespace === undefined
              ? []
              : [["namespace", particle.namespace] as const]),
            ["processContents", particle.processContents ?? "strict"],
          ]),
          occurs,
        };
    }
  }

  private simpleTypeXsd(
    key: string,
    node: SimpleType,
    document: SchemaDocument,
    info: SimpleInfo,
  ): string[] {
    const local = splitClarkName(key).local;
    return [
      `@xsdSimpleType ${this.qname(key, document)}`,
      ...this.derivationXsd(node, document, `${pascalCase(local)}SimpleType`, info),
    ];
  }

  /**
   * Whether `generateXsd` writes a simple type's restriction back from its
   * JSON Schema tags alone: a built-in base, and facets they all say.
   */
  private restrictionFromJson(
    node: SimpleType,
    info: SimpleInfo,
    document: SchemaDocument,
  ): boolean {
    const derivation = node.derivation;
    if (
      !this.jsonSchema ||
      derivation.kind !== "restriction" ||
      derivation.base === undefined ||
      info.list === true ||
      (info.literals?.length ?? 0) > 0
    ) {
      return false;
    }
    const key = this.set.resolveQName(derivation.base, document);
    const name = key === undefined ? undefined : splitClarkName(key);
    const written = xsdFromJson(info.category, constraintTags(info));
    return (
      name?.namespace === XSD_NAMESPACE &&
      written?.base === name.local &&
      sameFacets(written.facets, derivation.facets ?? [])
    );
  }

  /** The tags of a simple type's derivation; inline simple types become anonymous aliases. */
  private derivationXsd(
    node: SimpleType,
    document: SchemaDocument,
    hint: string,
    info: SimpleInfo,
  ): string[] {
    const tags: string[] = [];
    if (node.final !== undefined) {
      tags.push(`@xsdAttributes ${formatAttributes([["final", node.final]])}`);
    }
    const derivation = node.derivation;
    switch (derivation.kind) {
      case "restriction":
        // JSON Schema tags say it: no @xsd* tags needed.
        if (this.restrictionFromJson(node, info, document)) {
          break;
        }
        if (derivation.base !== undefined) {
          tags.push(`@xsdRestriction ${this.qnameOf(derivation.base, document)}`);
        } else if (derivation.simpleType !== undefined) {
          this.warn(
            document,
            `${hint}: a restriction of an inline simple type is not written back`,
          );
        }
        if ((derivation.facets ?? []).some((facet) => facet.kind === "enumeration")) {
          tags.push("@xsdEnumeration");
        }
        for (const facet of derivation.facets ?? []) {
          if (facet.kind !== "enumeration" && "value" in facet) {
            tags.push(`@xsdFacets ${formatAttributes([[facet.kind, String(facet.value)]])}`);
          }
        }
        break;
      case "list":
        if (derivation.itemType !== undefined) {
          tags.push(`@xsdList ${this.qnameOf(derivation.itemType, document)}`);
        } else if (derivation.simpleType !== undefined) {
          tags.push(
            `@xsdListItem ${this.anonymousSimpleType(derivation.simpleType, document, `${hint}Item`)}`,
          );
        }
        break;
      case "union": {
        const members = (derivation.memberTypes ?? "")
          .split(/\s+/)
          .filter(Boolean)
          .map((member) => this.qnameOf(member, document));
        const inline = (derivation.simpleTypes ?? []).map(
          (member) =>
            `@xsdUnionMember ${this.anonymousSimpleType(member, document, `${hint}Member`)}`,
        );
        tags.push(`@xsdUnion ${members.join(" ")}`.trimEnd(), ...inline);
        break;
      }
    }
    return tags;
  }

  /** An `@xsdAnonymous` alias standing for an inline simple type; returns its name. */
  private anonymousSimpleType(node: SimpleType, document: SchemaDocument, hint: string): string {
    const existing = this.anonymousSimpleTypes.get(node);
    if (existing !== undefined) {
      return existing;
    }
    const name = this.reserve(hint, "Type");
    this.anonymousSimpleTypes.set(node, name);
    const context: Context = {
      document,
      label: `simpleType "${name}"`,
      owner: name,
      order: Number.MAX_SAFE_INTEGER,
    };
    const decl = this.addDecl<AliasDecl>({
      seq: this.decls.length,
      form: "alias",
      name,
      order: context.order,
      doc: documentationOf(node.annotation),
      type: "string",
    });
    const info = this.simpleInfoOfNode(node, context);
    decl.type = expressionOf(info);
    decl.schema = constraintTags(info);
    decl.xsd = ["@xsdAnonymous", ...this.derivationXsd(node, document, name, info)];
    this.anonymousAliases.set(name, { node, info, document, decl });
    return name;
  }

  /** In round trips, a declaration per attribute group, its attributes as properties. */
  private addAttributeGroups(): void {
    for (const { key, node, document } of this.set.attributeGroups.values()) {
      const { local } = splitClarkName(key);
      const name = this.reserve(pascalCase(local), "Group");
      const context: Context = {
        document,
        label: `attributeGroup "${local}"`,
        owner: name,
        order: this.orderOf(node),
      };
      const props: Prop[] = [];
      this.attributes(node.attributes, node.anyAttribute, context, props);
      this.addDecl<ObjectDecl>({
        seq: this.decls.length,
        form: "object",
        name,
        order: context.order,
        doc: documentationOf(node.annotation),
        props,
        xsd: [`@xsdAttributeGroupDef ${this.qname(key, document)}`],
      });
    }
  }

  /**
   * One empty declaration per schema document, holding what belongs to the
   * document itself, and the global elements no declaration stands for.
   */
  private addHolders(): void {
    const holders = this.set.documents.map((document, index) => {
      const { schema } = document;
      const location = document.location.split("/").at(-1) ?? document.location;
      const name = this.reserve(`${pascalCase(location.replace(/\.xsd$/, ""))}Schema`, "Holder");
      const tags = [`@xsdSchema ${location}`];
      if (document.targetNamespace !== undefined) {
        tags.push(
          `@xsdTargetNamespace ${document.targetNamespace} ${this.prefixFor(document.targetNamespace, document)}`,
        );
      }
      const attributes: [string, string][] = [];
      for (const key of [
        "elementFormDefault",
        "attributeFormDefault",
        "version",
        "finalDefault",
        "blockDefault",
      ] as const) {
        const value = schema[key];
        if (value !== undefined) {
          attributes.push([key, value]);
        }
      }
      if (attributes.length > 0) {
        tags.push(`@xsdAttributes ${formatAttributes(attributes)}`);
      }
      const annotations = schema.content.filter((item) => item.kind === "annotation");
      for (const annotation of annotations) {
        for (const item of annotation.items) {
          if (item.kind === "appinfo") {
            tags.push(`@xsdAppinfo ${appinfoText(item.content)}`);
          }
        }
      }
      for (const item of schema.content) {
        if (item.kind === "import" && item.namespace !== undefined) {
          tags.push(`@xsdImport ${item.namespace} ${item.schemaLocation ?? ""}`.trimEnd());
        }
      }
      for (const { key, node, document: home } of this.set.attributes.values()) {
        if (home === document) {
          const doc = documentationOf(node.annotation);
          tags.push(
            `@xsdAttribute ${formatAttributes([
              ["name", splitClarkName(key).local],
              ...this.globalAttributeEntries(node, document),
              ...(doc === undefined ? [] : [["doc", doc] as [string, string]]),
            ])}`,
          );
        }
      }
      for (const { key, node, document: home } of this.set.elements.values()) {
        if (home === document && !this.built.has(`element ${key}`)) {
          const entries = this.elementEntries(node, document);
          const doc = documentationOf(node.annotation);
          tags.push(
            `@xsdElement ${formatAttributes([
              ["name", splitClarkName(key).local],
              ...entries,
              ...(doc === undefined ? [] : [["doc", doc] as [string, string]]),
            ])}`,
          );
        }
      }
      const docs = annotations
        .map((annotation) => documentationOf(annotation))
        .filter((doc) => doc !== undefined);
      return {
        seq: index,
        form: "object" as const,
        name,
        order: -1,
        doc: docs.length === 0 ? undefined : docs.join("\n\n"),
        props: [],
        xsd: tags,
      };
    });
    // Prefixes are complete once every holder has its tags.
    const prefixTags = [...this.prefixes].map(([uri, prefix]) => `@xsdPrefix ${prefix} ${uri}`);
    for (const holder of holders) {
      this.addDecl<ObjectDecl>({ ...holder, xsd: [...holder.xsd, ...prefixTags] });
    }
  }

  // --- printing -------------------------------------------------------------

  private print(): string {
    if (this.roundTrip && this.jsonSchema) {
      this.preferJsonTags();
    }
    const sorted = this.decls.toSorted((a, b) => a.order - b.order || a.seq - b.seq);
    const decls = this.style === "class" ? basesFirst(sorted) : sorted;
    const blocks = decls.map((decl) =>
      decl.form === "alias" ? this.printAlias(decl) : this.printObject(decl),
    );
    const header = ["// Generated by @xmlez/xsd-codegen. Do not edit.", ""];
    if (this.usesXmlNode) {
      header.push(`import type { XmlNode } from "@xmlez/adapter";`, "");
    }
    return `${[...header, blocks.join("\n\n")].join("\n")}\n`;
  }

  /**
   * Leaves out what a property's `@xsdAttributes` say that its JSON Schema
   * tags say too, and the inline simple types no tag names any more.
   */
  private preferJsonTags(): void {
    const dropped = new Set<string>();
    for (const decl of this.decls) {
      if (decl.form === "object") {
        for (const prop of decl.props) {
          prop.xsd = this.preferJson(prop, dropped);
        }
      }
    }
    const texts = this.decls.flatMap((decl) => [
      ...(decl.xsd ?? []),
      ...(decl.form === "object" ? decl.props.flatMap((prop) => prop.xsd ?? []) : []),
    ]);
    for (const name of dropped) {
      const reference = new RegExp(`(^|[\\s=\\[])${name}(?![\\w$])`);
      const alias = this.anonymousAliases.get(name)?.decl;
      if (alias !== undefined && !texts.some((text) => reference.test(text))) {
        this.decls.splice(this.decls.indexOf(alias), 1);
      }
    }
  }

  private preferJson(prop: Prop, dropped: Set<string>): readonly string[] | undefined {
    const simple = prop.simple;
    if (
      prop.xsd === undefined ||
      prop.array ||
      simple === undefined ||
      (prop.tag !== "attribute" && prop.tag !== "element" && prop.tag !== "text")
    ) {
      return prop.xsd;
    }
    const json = schemaTags(prop);
    const { info } = simple;
    const plain = !simple.named && info.list !== true && (info.literals?.length ?? 0) === 0;
    const redundant = (key: string, value: string): boolean => {
      switch (key) {
        case "type": {
          // A built-in type the TypeScript type and JSON Schema tags give.
          const written = plain ? xsdFromJson(info.category, json) : undefined;
          return (
            written !== undefined && written.facets.length === 0 && value === `xs:${written.base}`
          );
        }
        case "simpleType": {
          // An inline restriction the property's JSON Schema tags write (text takes no facets).
          const anonymous = this.anonymousAliases.get(value);
          const replaced =
            prop.tag !== "text" &&
            anonymous !== undefined &&
            anonymous.decl.doc === undefined &&
            anonymous.node.final === undefined &&
            // Without facets, generateXsd writes the built-in type, not an inline one.
            hasFacets(anonymous.node) &&
            this.restrictionFromJson(anonymous.node, anonymous.info, anonymous.document);
          if (replaced) {
            dropped.add(value);
          }
          return replaced;
        }
        case "default":
          return valueFromJson(json, "default") === value;
        case "fixed":
          return valueFromJson(json, "const") === value;
        default:
          return false;
      }
    };
    const prefix = "@xsdAttributes ";
    return prop.xsd.flatMap((tag) => {
      const parsed = tag.startsWith(prefix) ? parseAttributes(tag.slice(prefix.length)) : tag;
      if (typeof parsed === "string") {
        return [tag];
      }
      const kept = [...parsed].filter(([key, value]) => !redundant(key, value));
      return kept.length === 0 ? [] : [`${prefix}${formatAttributes(kept)}`];
    });
  }

  private printAlias(decl: AliasDecl): string {
    return [
      ...jsDoc("", decl.doc, [
        ...(this.jsonSchema ? (decl.schema ?? []) : []),
        ...(decl.xsd ?? []),
      ]),
      `export type ${decl.name} = ${decl.type};`,
    ].join("\n");
  }

  private printObject(decl: ObjectDecl): string {
    const tags: string[] = [];
    if (decl.root !== undefined) {
      tags.push(`@xmlRoot ${decl.root}`);
    }
    if (decl.namespace !== undefined) {
      tags.push(`@xmlNamespace ${decl.namespace} ${this.prefixes.get(decl.namespace) ?? ""}`);
    }
    tags.push(...(decl.xsd ?? []));
    const props = decl.props.toSorted(
      (a, b) => TAG_ORDER.indexOf(a.tag) - TAG_ORDER.indexOf(b.tag),
    );
    const modifiers = this.style === "class" ? "declare readonly" : "readonly";
    const lines = props.flatMap((prop) => [
      ...jsDoc("  ", prop.doc, [
        ...propTags(prop, decl.namespace, this.prefixes),
        ...(this.jsonSchema ? schemaTags(prop) : []),
        ...(prop.xsd ?? []),
      ]),
      `  ${modifiers} ${prop.name}${prop.optional ? "?" : ""}: ${typeExpression(prop)};`,
    ]);
    if (this.style === "class") {
      const constructor = [
        `  constructor(init: ${decl.name}) {`,
        decl.extends === undefined ? "    Object.assign(this, init);" : "    super(init);",
        "  }",
      ];
      const members = lines.length === 0 ? constructor : [...lines, "", ...constructor];
      const extendsClause = decl.extends === undefined ? "" : ` extends ${decl.extends}`;
      return [
        ...jsDoc("", decl.doc, tags),
        `export class ${decl.name}${extendsClause} {`,
        ...members,
        "}",
      ].join("\n");
    }
    const body = lines.length === 0 ? "{}" : `{\n${lines.join("\n")}\n}`;
    const head =
      this.style === "interface"
        ? `export interface ${decl.name}${decl.extends === undefined ? "" : ` extends ${decl.extends}`} ${body}`
        : `export type ${decl.name} = ${decl.extends === undefined ? "" : `${decl.extends} & `}${body};`;
    return [...jsDoc("", decl.doc, tags), head].join("\n");
  }
}

function hasFacets(node: SimpleType): boolean {
  return node.derivation.kind === "restriction" && (node.derivation.facets?.length ?? 0) > 0;
}

/**
 * Declarations in the given order, except that a class comes after the class
 * it extends: classes cannot be used before they are declared.
 */
function basesFirst(decls: readonly Decl[]): Decl[] {
  const byName = new Map(decls.map((decl) => [decl.name, decl]));
  const done = new Set<Decl>();
  const result: Decl[] = [];
  const visit = (decl: Decl): void => {
    if (done.has(decl)) {
      return;
    }
    done.add(decl);
    const base =
      decl.form === "object" && decl.extends !== undefined ? byName.get(decl.extends) : undefined;
    if (base !== undefined) {
      visit(base);
    }
    result.push(decl);
  };
  for (const decl of decls) {
    visit(decl);
  }
  return result;
}

/**
 * Generates TypeScript declarations for a schema set, annotated with
 * `@xmlez/xml-docs` tags so that xml-docs can generate a parser and builder,
 * and with ts-json-schema-generator tags for the schema's facets.
 *
 * Every non-abstract global element with complex content becomes a root
 * declaration; named types become interfaces (or object types) and type
 * aliases. Constructs the output cannot represent exactly are reported as
 * warnings.
 *
 * @param set - A schema set from `loadSchemaSet`.
 * @param options - The declaration style, and which tags to write.
 * @returns The module's code, and warnings.
 */
export function generateTypes(set: SchemaSet, options: CodegenOptions = {}): CodegenResult {
  const generator = new Generator(
    set,
    options.style ?? "interface",
    options.roundTrip ?? false,
    options.jsonSchema ?? true,
  );
  const code = generator.run();
  return { code, diagnostics: generator.diagnostics };
}

/**
 * Loads a schema with `loadSchemaSet` and generates declarations for it, as
 * {@link generateTypes} does; diagnostics of both are returned, the loader's
 * first.
 *
 * @param location - The schema's location, passed to `options.load`.
 * @param options - How to load documents, and the generator's options.
 * @example
 * ```ts
 * import { readFile, writeFile } from "node:fs/promises";
 * import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
 * import { generateTypesFromXsd } from "@xmlez/xsd-codegen";
 *
 * const { code, diagnostics } = await generateTypesFromXsd("schemas/library.xsd", {
 *   adapter: fastXmlParserAdapter,
 *   load: (location) => readFile(location, "utf8"),
 * });
 * await writeFile("src/library.ts", code);
 * ```
 */
export async function generateTypesFromXsd(
  location: string,
  options: CodegenOptions & LoadSchemaSetOptions,
): Promise<CodegenResult> {
  const set = await loadSchemaSet(location, options);
  const result = generateTypes(set, options);
  return { code: result.code, diagnostics: [...set.diagnostics, ...result.diagnostics] };
}

/** The text of an `<appinfo>`, on one line. */
function appinfoText(nodes: readonly XmlNode[] | undefined): string {
  return (nodes ?? [])
    .map((node) => ("#text" in node ? String(node["#text"]) : ""))
    .join("")
    .replaceAll(/\s+/g, " ")
    .trim();
}

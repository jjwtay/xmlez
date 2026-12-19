import type { Node, SourceFile, TypeNode } from "typescript/ast";
import { getCombinedModifierFlags, ModifierFlags } from "typescript/ast";
import {
  isArrayTypeNode,
  isClassDeclaration,
  isInterfaceDeclaration,
  isIntersectionTypeNode,
  isLiteralTypeNode,
  isParenthesizedTypeNode,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isStringLiteral as isStringLiteralNode,
  isTypeAliasDeclaration,
  isTypeLiteralNode,
  isTypeOperatorNode,
  isTypeReferenceNode,
  isUnionTypeNode,
} from "typescript/ast/is";
import {
  type Checker,
  isIntersectionType,
  type JSDocTagInfo,
  type Program,
  type Project,
  type StringLiteralType,
  type Symbol as TsSymbol,
  SymbolFlags,
  type Type,
  TypeFlags,
  type TypeReference,
  type UnionType,
} from "typescript/sync";

import type { XmlDocsDiagnostic } from "../types.js";
import { clark, elementNamesOf, namespacesOf } from "./model.js";
import type {
  AliasModel,
  Annotation,
  ChoiceField,
  ChoiceMember,
  TypedField,
  TypedMember,
  DocumentModel,
  FieldModel,
  Namespace,
  ScalarType,
  TypeModel,
  ValueType,
} from "./model.js";

/** What every field model has besides its kind. */
type FieldCommon = Pick<
  ChoiceField,
  "property" | "optional" | "declaredBy" | "alias" | "doc" | "annotations"
>;

const TYPE_TAGS: ReadonlySet<string> = new Set(["xmlRoot", "xmlNamespace"]);
const PROPERTY_TAGS: ReadonlySet<string> = new Set([
  "xmlAttribute",
  "xmlElement",
  "xmlText",
  "xmlList",
  "xmlItem",
  "xmlIgnore",
  "xmlKind",
  "xmlType",
  "xmlAny",
  "xmlAnyAttribute",
  "xmlNamespace",
  "xmlTokens",
]);
/** Tags that decide how a property maps to XML; at most one per property. */
const KIND_TAGS: readonly string[] = [
  "xmlAttribute",
  "xmlElement",
  "xmlText",
  "xmlList",
  "xmlKind",
  "xmlType",
  "xmlAny",
  "xmlAnyAttribute",
];
const SCALAR_REQUIREMENT = "requires a string, number, boolean or string literal union value";
const TOKENS_REQUIREMENT =
  "@xmlTokens requires an array of string, number, boolean or string literal values";

/** XML names are restricted to an ASCII subset of the XML `QName` production. */
const XML_NAME = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;
const NCNAME = /^[A-Za-z_][\w.-]*$/;

type DeclarationNode = Node & { readonly typeParameters?: readonly Node[] | undefined };

export interface ExtractResult {
  readonly model: DocumentModel;
  readonly diagnostics: readonly XmlDocsDiagnostic[];
}

function isUnion(type: Type): type is UnionType {
  return (type.flags & TypeFlags.Union) !== 0;
}

function isStringLiteral(type: Type): type is StringLiteralType {
  return (type.flags & TypeFlags.StringLiteral) !== 0;
}

/** An object type, or an intersection of object types such as `Base & { … }`. */
function isObject(type: Type): boolean {
  if ((type.flags & TypeFlags.Object) !== 0) {
    return true;
  }
  return isIntersectionType(type) && type.getTypes().every(isObject);
}

function scalarOf(type: Type): ScalarType | undefined {
  if ((type.flags & TypeFlags.String) !== 0) {
    return { kind: "string" };
  }
  if ((type.flags & TypeFlags.Number) !== 0) {
    return { kind: "number" };
  }
  if ((type.flags & TypeFlags.Boolean) !== 0) {
    return { kind: "boolean" };
  }
  if (isStringLiteral(type)) {
    return { kind: "enum", values: [type.value], allowNumber: false };
  }
  if (isUnion(type)) {
    const members = type.getTypes();
    const literals = members.filter(isStringLiteral);
    const numbers = members.filter((member) => (member.flags & TypeFlags.Number) !== 0);
    if (literals.length > 0 && literals.length + numbers.length === members.length) {
      return {
        kind: "enum",
        values: literals.map((member) => member.value),
        allowNumber: numbers.length > 0,
      };
    }
  }
  return undefined;
}

/** The type written on a property, if any. */
function typeNodeOf(node: Node): TypeNode | undefined {
  return isPropertySignatureDeclaration(node) || isPropertyDeclaration(node)
    ? node.type
    : undefined;
}

/** Tags that may appear on at most one property of a type. */
function singletonTagOf(field: FieldModel): string | undefined {
  switch (field.kind) {
    case "text":
      return "@xmlText";
    case "kind":
      return "@xmlKind";
    case "typeName":
      return "@xmlType";
    case "any":
      return "@xmlAny";
    case "anyAttribute":
      return "@xmlAnyAttribute";
    default:
      return undefined;
  }
}

/** A list of scalar items; nested arrays are not lists. */
function tokensOf(item: Type): ScalarType | undefined {
  const scalar = scalarOf(item);
  return scalar === undefined ? undefined : { kind: "tokens", item: scalar };
}

function writeAttributeName(namespace: Namespace | undefined, local: string): string {
  return namespace === undefined ? local : `${namespace.prefix}:${local}`;
}

function tagText(tag: JSDocTagInfo | undefined): string {
  return tag?.text?.trim() ?? "";
}

export interface ExtractOptions {
  /** Describe every exported type and scalar alias of the files, not only `@xmlRoot` types and what they use. */
  readonly all?: boolean;
}

/** Reads `@xml*` annotations from a program into a {@link DocumentModel}. */
export function extract(
  program: Program,
  files: readonly string[],
  options: ExtractOptions = {},
): ExtractResult {
  const project: Project = program.getProject();
  const checker: Checker = project.checker;
  const diagnostics: XmlDocsDiagnostic[] = [];
  const types = new Map<string, TypeModel>();
  const declarations = new Map<string, Node>();
  const queue: { readonly name: string; readonly symbol: TsSymbol; readonly node: Node }[] = [];
  const roots = new Map<string, string>();
  const exportsByFile = new Map<string, ReadonlySet<string>>();

  const report = (node: Node, message: string): void => {
    const sourceFile = node.getSourceFile();
    const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile, true));
    diagnostics.push({
      file: sourceFile.fileName,
      line: position.line + 1,
      column: position.character + 1,
      message,
    });
  };

  const exportedNames = (sourceFile: SourceFile): ReadonlySet<string> => {
    let names = exportsByFile.get(sourceFile.fileName);
    if (names === undefined) {
      const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
      names = new Set(
        moduleSymbol === undefined
          ? []
          : checker.getExportsOfModule(moduleSymbol).map((symbol) => symbol.name),
      );
      exportsByFile.set(sourceFile.fileName, names);
    }
    return names;
  };

  const xmlTags = (symbol: TsSymbol): readonly JSDocTagInfo[] =>
    checker.getJsDocTagsOfSymbol(symbol).filter((tag) => tag.name.startsWith("xml"));

  const validName = (name: string, node: Node): boolean => {
    if (XML_NAME.test(name)) {
      return true;
    }
    report(node, `Invalid XML name "${name}"`);
    return false;
  };

  const declarationOf = (symbol: TsSymbol): DeclarationNode | undefined =>
    symbol.declarations[0]?.resolve(project);

  /**
   * The string literals of a type as written, following aliases: the checker
   * orders union members by when each literal type was first created.
   */
  const literalOrder = (typeNode: TypeNode | undefined, depth = 0): string[] => {
    if (typeNode === undefined || depth > 16) {
      return [];
    }
    if (isParenthesizedTypeNode(typeNode) || isTypeOperatorNode(typeNode)) {
      return literalOrder(typeNode.type, depth);
    }
    if (isArrayTypeNode(typeNode)) {
      return literalOrder(typeNode.elementType, depth);
    }
    if (isUnionTypeNode(typeNode)) {
      return typeNode.types.flatMap((member) => literalOrder(member, depth));
    }
    if (isLiteralTypeNode(typeNode)) {
      return isStringLiteralNode(typeNode.literal) ? [typeNode.literal.text] : [];
    }
    if (isTypeReferenceNode(typeNode)) {
      let symbol = checker.getSymbolAtLocation(typeNode.typeName);
      if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
        symbol = checker.getAliasedSymbol(symbol);
      }
      const declaration = symbol === undefined ? undefined : declarationOf(symbol);
      if (declaration !== undefined && isTypeAliasDeclaration(declaration)) {
        return literalOrder(declaration.type, depth + 1);
      }
      // `Array<T>`, `ReadonlyArray<T>`
      return literalOrder(typeNode.typeArguments?.[0], depth + 1);
    }
    return [];
  };

  /** A scalar whose string literals are in source order, when its type node is known. */
  const literalsInSourceOrder = (
    scalar: ScalarType,
    typeNode: TypeNode | undefined,
  ): ScalarType => {
    if (scalar.kind === "tokens") {
      return { ...scalar, item: literalsInSourceOrder(scalar.item, typeNode) };
    }
    if (scalar.kind !== "enum") {
      return scalar;
    }
    const order = literalOrder(typeNode);
    const position = (value: string): number => {
      const index = order.indexOf(value);
      return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };
    return { ...scalar, values: scalar.values.toSorted((a, b) => position(a) - position(b)) };
  };

  /** Checks that a named object type can be imported by generated code, then queues it. */
  const requireNamedType = (type: Type, node: Node): string | undefined => {
    const symbol = type.getAliasSymbol() ?? type.getSymbol();
    if (symbol === undefined || symbol.name.startsWith("__")) {
      report(node, "Anonymous object types are not supported; declare a named, exported interface");
      return undefined;
    }
    const declaration = declarationOf(symbol);
    if (declaration === undefined) {
      report(node, `Unsupported type '${checker.typeToString(type)}'`);
      return undefined;
    }
    if ((declaration.typeParameters?.length ?? 0) > 0) {
      report(node, "Generic types are not supported");
      return undefined;
    }
    const sourceFile = declaration.getSourceFile();
    if (sourceFile.fileName.endsWith(".d.ts")) {
      report(node, `Type '${symbol.name}' must be declared in a source file of the program`);
      return undefined;
    }
    if (
      !isInterfaceDeclaration(declaration) &&
      !isTypeAliasDeclaration(declaration) &&
      !isClassDeclaration(declaration)
    ) {
      report(node, `Unsupported type '${checker.typeToString(type)}'`);
      return undefined;
    }
    if (
      isClassDeclaration(declaration) &&
      (getCombinedModifierFlags(declaration) & ModifierFlags.Abstract) !== 0
    ) {
      report(node, `Class '${symbol.name}' is abstract and cannot be constructed`);
      return undefined;
    }
    if (!exportedNames(sourceFile).has(symbol.name)) {
      report(node, `Type '${symbol.name}' must be exported`);
      return undefined;
    }
    const known = declarations.get(symbol.name);
    if (known === undefined) {
      declarations.set(symbol.name, declaration);
      queue.push({ name: symbol.name, symbol, node: declaration });
    } else if (known.pos !== declaration.pos || known.getSourceFile() !== sourceFile) {
      report(node, `Duplicate type name '${symbol.name}'`);
      return undefined;
    }
    return symbol.name;
  };

  /**
   * Parses an `@xmlNamespace uri prefix` tag. On a property, a tag without
   * text means "no namespace". Returns `null` for an invalid tag.
   */
  const parseNamespace = (
    tag: JSDocTagInfo,
    node: Node,
    onProperty: boolean,
  ): Namespace | undefined | null => {
    const text = tagText(tag);
    if (text === "" && onProperty) {
      return undefined;
    }
    const parts = text.split(/\s+/);
    const [uri, prefix] = parts;
    if (parts.length !== 2 || uri === undefined || prefix === undefined) {
      report(node, "@xmlNamespace requires a namespace URI and a prefix");
      return null;
    }
    if (!NCNAME.test(prefix)) {
      report(node, `Invalid namespace prefix "${prefix}"`);
      return null;
    }
    return { uri, prefix };
  };

  /** A type's own `@xmlNamespace`, without diagnostics (they are reported when the type is described). */
  const typeNamespaces = new Map<TsSymbol, Namespace | undefined>();
  const typeNamespaceOf = (symbol: TsSymbol): Namespace | undefined => {
    if (!typeNamespaces.has(symbol)) {
      const tag = xmlTags(symbol).find((candidate) => candidate.name === "xmlNamespace");
      const parts = tagText(tag).split(/\s+/);
      const [uri, prefix] = parts;
      typeNamespaces.set(
        symbol,
        parts.length === 2 && uri !== undefined && prefix !== undefined && NCNAME.test(prefix)
          ? { uri, prefix }
          : undefined,
      );
    }
    return typeNamespaces.get(symbol);
  };

  /** The interface or type alias whose body declares `node`. */
  const declaringTypeOf = (node: Node): TsSymbol | undefined => {
    for (
      let current: Node | undefined = node.parent;
      current !== undefined;
      current = current.parent
    ) {
      if (isInterfaceDeclaration(current) || isTypeAliasDeclaration(current)) {
        return checker.getSymbolAtLocation(current.name);
      }
      if (isClassDeclaration(current)) {
        return current.name === undefined ? undefined : checker.getSymbolAtLocation(current.name);
      }
    }
    return undefined;
  };

  /** `Array<T>` and `ReadonlyArray<T>` are type references. */
  const isArray = (type: Type): type is TypeReference => checker.isArrayType(type);

  const arrayElementOf = (type: Type): Type | undefined =>
    isArray(type) ? checker.getTypeArguments(type)[0] : undefined;

  const valueTypeOf = (type: Type, node: Node): ValueType | undefined => {
    if (arrayElementOf(type) !== undefined) {
      report(node, "Nested arrays are not supported");
      return undefined;
    }
    const scalar = scalarOf(type);
    if (scalar !== undefined) {
      return literalsInSourceOrder(scalar, typeNodeOf(node));
    }
    if (isObject(type)) {
      const name = requireNamedType(type, node);
      return name === undefined ? undefined : { kind: "object", name };
    }
    report(node, `Unsupported type '${checker.typeToString(type)}'`);
    return undefined;
  };

  /** The `@xmlKind` property of an object type, if it has one. */
  const kindOf = (
    type: Type,
  ): { readonly property: string; readonly value: string } | undefined => {
    for (const property of checker.getPropertiesOfType(type)) {
      if (xmlTags(property).some((tag) => tag.name === "xmlKind")) {
        const propertyType = checker.getTypeOfSymbol(property);
        return isStringLiteral(propertyType)
          ? { property: property.name, value: propertyType.value }
          : undefined;
      }
    }
    return undefined;
  };

  const isXmlNodeArray = (type: Type): boolean =>
    arrayElementOf(type)?.getAliasSymbol()?.name === "XmlNode";

  const isStringRecord = (type: Type): boolean => {
    if (!isObject(type) || checker.getPropertiesOfType(type).length > 0) {
      return false;
    }
    const infos = checker.getIndexInfosOfType(type);
    return (
      infos.length === 1 &&
      infos.every(
        (info) =>
          (info.keyType.flags & TypeFlags.String) !== 0 &&
          (info.valueType.flags & TypeFlags.String) !== 0,
      )
    );
  };

  /**
   * The member type nodes of the union a property is declared with, in source
   * order (the checker orders union members by its own type ids). Follows
   * parentheses, `readonly`, arrays and type aliases.
   */
  const unionMemberNodes = (typeNode: TypeNode | undefined, depth = 0): readonly TypeNode[] => {
    if (typeNode === undefined || depth > 8) {
      return [];
    }
    if (isParenthesizedTypeNode(typeNode) || isTypeOperatorNode(typeNode)) {
      return unionMemberNodes(typeNode.type, depth + 1);
    }
    if (isArrayTypeNode(typeNode)) {
      return unionMemberNodes(typeNode.elementType, depth + 1);
    }
    if (isUnionTypeNode(typeNode)) {
      return typeNode.types;
    }
    if (isTypeReferenceNode(typeNode)) {
      const [argument] = typeNode.typeArguments ?? [];
      if (argument !== undefined) {
        return unionMemberNodes(argument, depth + 1);
      }
      let symbol = checker.getSymbolAtLocation(typeNode.typeName);
      if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
        symbol = checker.getAliasedSymbol(symbol);
      }
      const declaration = symbol === undefined ? undefined : declarationOf(symbol);
      if (declaration !== undefined && isTypeAliasDeclaration(declaration)) {
        return unionMemberNodes(declaration.type, depth + 1);
      }
    }
    return [];
  };

  const inSourceOrder = (members: readonly Type[], property: Node): readonly Type[] => {
    const typeNode =
      isPropertySignatureDeclaration(property) || isPropertyDeclaration(property)
        ? property.type
        : undefined;
    const order = unionMemberNodes(typeNode).map((node) => checker.getTypeFromTypeNode(node).id);
    const position = (type: Type): number => {
      const index = order.indexOf(type.id);
      return index === -1 ? order.length : index;
    };
    return members.toSorted((a, b) => position(a) - position(b));
  };

  const choiceOf = (
    members: readonly Type[],
    base: FieldCommon,
    repeated: boolean,
    text: boolean,
    namespace: Namespace | undefined,
    node: Node,
  ): ChoiceField | undefined => {
    const resolved: ChoiceMember[] = [];
    let discriminant: string | undefined;
    for (const member of members) {
      const kind = kindOf(member);
      if (kind === undefined) {
        report(node, "Every member of a union must have an @xmlKind property");
        return undefined;
      }
      if (discriminant !== undefined && discriminant !== kind.property) {
        report(node, "Union members must use the same @xmlKind property");
        return undefined;
      }
      discriminant = kind.property;
      const memberSymbol = member.getAliasSymbol() ?? member.getSymbol();
      const memberNamespace =
        (memberSymbol === undefined ? undefined : typeNamespaceOf(memberSymbol)) ?? namespace;
      if (
        resolved.some(
          (entry) => entry.xmlName === kind.value && entry.namespace?.uri === memberNamespace?.uri,
        )
      ) {
        report(node, `Union members share the @xmlKind "${kind.value}"`);
        return undefined;
      }
      const typeName = requireNamedType(member, node);
      if (typeName === undefined) {
        return undefined;
      }
      resolved.push({ typeName, xmlName: kind.value, namespace: memberNamespace });
    }
    return discriminant === undefined
      ? undefined
      : { ...base, kind: "choice", repeated, text, discriminant, members: resolved };
  };

  /** A type's `@xmlType` property, its value and namespace, without diagnostics. */
  const typeNameOf = (
    type: Type,
  ):
    | {
        readonly property: string;
        readonly value: string;
        readonly optional: boolean;
        readonly namespace: Namespace | undefined;
      }
    | undefined => {
    for (const property of checker.getPropertiesOfType(type)) {
      const tag = xmlTags(property).find((candidate) => candidate.name === "xmlType");
      if (tag === undefined) {
        continue;
      }
      const declared = checker.getTypeOfSymbol(property);
      const literal = isUnion(declared) ? checker.getNonNullableType(declared) : declared;
      if (!isStringLiteral(literal)) {
        return undefined;
      }
      const parts = tagText(tag).split(/\s+/);
      const [uri, prefix] = parts;
      const declaration = declarationOf(property);
      const declaring = declaration === undefined ? undefined : declaringTypeOf(declaration);
      return {
        property: property.name,
        value: literal.value,
        optional: (property.flags & SymbolFlags.Optional) !== 0,
        namespace:
          parts.length === 2 && uri !== undefined && prefix !== undefined
            ? { uri, prefix }
            : declaring === undefined
              ? undefined
              : typeNamespaceOf(declaring),
      };
    }
    return undefined;
  };

  const typedOf = (
    members: readonly Type[],
    base: FieldCommon,
    repeated: boolean,
    xmlName: string,
    namespace: Namespace | undefined,
    node: Node,
  ): TypedField | undefined => {
    const resolved: TypedMember[] = [];
    let discriminant: string | undefined;
    let fallback: string | undefined;
    for (const member of members) {
      const typeName = typeNameOf(member);
      if (typeName === undefined) {
        return undefined;
      }
      if (discriminant !== undefined && discriminant !== typeName.property) {
        report(node, "Union members must use the same @xmlType property");
        return undefined;
      }
      discriminant = typeName.property;
      if (
        resolved.some(
          (entry) =>
            entry.value === typeName.value && entry.namespace?.uri === typeName.namespace?.uri,
        )
      ) {
        report(node, `Union members share the @xmlType "${typeName.value}"`);
        return undefined;
      }
      const name = requireNamedType(member, node);
      if (name === undefined) {
        return undefined;
      }
      if (typeName.optional) {
        if (fallback !== undefined) {
          report(
            node,
            "Only one member of an @xmlType union may have an optional @xmlType property",
          );
          return undefined;
        }
        fallback = name;
      }
      resolved.push({ typeName: name, value: typeName.value, namespace: typeName.namespace });
    }
    return discriminant === undefined
      ? undefined
      : {
          ...base,
          kind: "typed",
          xmlName,
          namespace,
          repeated,
          discriminant,
          fallback,
          members: resolved,
        };
  };

  const fieldOf = (
    property: TsSymbol,
    fallback: Node,
    readingNamespace: Namespace | undefined,
    ownerName: string,
  ): FieldModel | undefined => {
    const node: Node = declarationOf(property) ?? fallback;
    const tags = xmlTags(property);
    const unknown = tags.find((tag) => !PROPERTY_TAGS.has(tag.name));
    if (unknown !== undefined) {
      report(node, `Unknown tag @${unknown.name}`);
      return undefined;
    }
    if (tags.some((tag) => tag.name === "xmlIgnore")) {
      return undefined;
    }
    const kindTags = tags.filter((tag) => KIND_TAGS.includes(tag.name));
    if (kindTags.length > 1) {
      report(node, `Only one of ${KIND_TAGS.map((tag) => `@${tag}`).join(", ")} may be used`);
      return undefined;
    }
    const [kindTag] = kindTags;
    const kind = kindTag?.name ?? "xmlElement";
    const itemTag = tags.find((tag) => tag.name === "xmlItem");
    if (itemTag !== undefined && kind !== "xmlList") {
      report(node, "@xmlItem requires @xmlList");
      return undefined;
    }
    const optional = (property.flags & SymbolFlags.Optional) !== 0;
    const declared = checker.getTypeOfSymbol(property);
    // Strip `undefined` from optional properties; only unions can contain it, and
    // getNonNullableType would turn `unknown` into `{}`.
    const type = isUnion(declared) ? checker.getNonNullableType(declared) : declared;
    const xmlName = tagText(kindTag) || property.name;
    const declaringSymbol =
      declarationOf(property) === undefined ? undefined : declaringTypeOf(node);
    const base = {
      property: property.name,
      optional,
      declaredBy: declaringSymbol?.name ?? ownerName,
      alias: aliasOfProperty(node),
      doc: docOf(property),
      annotations: annotationsOf(property),
    };
    const tokensTag = tags.find((tag) => tag.name === "xmlTokens");
    if (tokensTag !== undefined && kind !== "xmlElement") {
      report(
        node,
        "@xmlTokens applies to elements only; attribute and text arrays are always lists",
      );
      return undefined;
    }
    const namespaceTag = tags.find((tag) => tag.name === "xmlNamespace");
    if (
      namespaceTag !== undefined &&
      kind !== "xmlElement" &&
      kind !== "xmlList" &&
      kind !== "xmlAttribute"
    ) {
      report(node, "@xmlNamespace applies to elements and attributes only");
      return undefined;
    }
    const declaring = declarationOf(property) === undefined ? undefined : declaringTypeOf(node);
    let namespace = declaring === undefined ? readingNamespace : typeNamespaceOf(declaring);
    if (namespaceTag !== undefined) {
      const parsed = parseNamespace(namespaceTag, node, true);
      if (parsed === null) {
        return undefined;
      }
      namespace = parsed;
    }

    switch (kind) {
      case "xmlKind":
        if (!isStringLiteral(type)) {
          report(node, "@xmlKind requires a single string literal type");
          return undefined;
        }
        return { ...base, kind: "kind", value: type.value };
      case "xmlType": {
        if (!isStringLiteral(type)) {
          report(node, "@xmlType requires a single string literal type");
          return undefined;
        }
        const typeTag = tags.find((tag) => tag.name === "xmlType");
        const parsed = typeTag === undefined ? undefined : parseNamespace(typeTag, node, true);
        if (parsed === null) {
          return undefined;
        }
        // A bare @xmlType names a type in its declaring type's namespace.
        return { ...base, kind: "typeName", value: type.value, namespace: parsed ?? namespace };
      }
      case "xmlAny":
        if (!isXmlNodeArray(type)) {
          report(node, "@xmlAny requires an XmlNode[] type");
          return undefined;
        }
        return { ...base, kind: "any" };
      case "xmlAnyAttribute":
        if (!isStringRecord(type)) {
          report(node, "@xmlAnyAttribute requires a Record<string, string> type");
          return undefined;
        }
        return { ...base, kind: "anyAttribute" };
      case "xmlAttribute":
      case "xmlText": {
        const item = arrayElementOf(type);
        const read = item === undefined ? scalarOf(type) : tokensOf(item);
        const scalar =
          read === undefined ? undefined : literalsInSourceOrder(read, typeNodeOf(node));
        if (scalar === undefined) {
          report(node, `@${kind} ${SCALAR_REQUIREMENT}`);
          return undefined;
        }
        if (kind === "xmlText") {
          return { ...base, kind: "text", type: scalar };
        }
        // Unprefixed attributes are in no namespace, whatever their element's.
        const attributeNamespace =
          namespaceTag === undefined
            ? undefined
            : (parseNamespace(namespaceTag, node, true) ?? undefined);
        return validName(xmlName, node)
          ? { ...base, kind: "attribute", xmlName, namespace: attributeNamespace, type: scalar }
          : undefined;
      }
      default:
        break;
    }
    const element = arrayElementOf(type);
    if (tokensTag !== undefined) {
      const tokens = element === undefined ? undefined : tokensOf(element);
      if (tokens === undefined) {
        report(node, TOKENS_REQUIREMENT);
        return undefined;
      }
      return validName(xmlName, node)
        ? { ...base, kind: "element", xmlName, namespace, type: tokens, repeated: false }
        : undefined;
    }
    if (kind === "xmlList") {
      if (element === undefined) {
        report(node, "@xmlList requires an array type");
        return undefined;
      }
      const itemName = tagText(itemTag) || "item";
      if (!validName(xmlName, node) || !validName(itemName, node)) {
        return undefined;
      }
      const valueType = valueTypeOf(element, node);
      return valueType === undefined
        ? undefined
        : { ...base, kind: "list", xmlName, itemName, namespace, type: valueType };
    }
    const single = element ?? type;
    const union = isUnion(single) ? single.getTypes() : [];
    const objects = union.filter(isObject);
    if (
      objects.length > 0 &&
      objects.length === union.length &&
      objects.every((member) => typeNameOf(member) !== undefined)
    ) {
      return validName(xmlName, node)
        ? typedOf(
            inSourceOrder(objects, node),
            base,
            element !== undefined,
            xmlName,
            namespace,
            node,
          )
        : undefined;
    }
    const strings = union.filter((member) => (member.flags & TypeFlags.String) !== 0);
    if (
      objects.length > 0 &&
      strings.length <= 1 &&
      objects.length + strings.length === union.length
    ) {
      if (tagText(kindTag) !== "") {
        report(
          node,
          "Element names of union members come from @xmlKind; remove the name from @xmlElement",
        );
        return undefined;
      }
      if (strings.length === 1 && element === undefined) {
        report(node, "A union with string reads mixed content and must be an array");
        return undefined;
      }
      return choiceOf(
        inSourceOrder(objects, node),
        base,
        element !== undefined,
        strings.length === 1,
        namespace,
        node,
      );
    }
    if (!validName(xmlName, node)) {
      return undefined;
    }
    const valueType = valueTypeOf(single, node);
    return valueType === undefined
      ? undefined
      : {
          ...base,
          kind: "element",
          xmlName,
          namespace,
          type: valueType,
          repeated: element !== undefined,
        };
  };

  const docOf = (symbol: TsSymbol): string | undefined => {
    const text = checker.getDocumentationCommentOfSymbol(symbol).trim();
    return text === "" ? undefined : text;
  };

  const annotationsOf = (symbol: TsSymbol): readonly Annotation[] =>
    checker
      .getJsDocTagsOfSymbol(symbol)
      .filter((tag) => !tag.name.startsWith("xml"))
      .map((tag) => ({ name: tag.name, text: tagText(tag) }));

  /** The type alias a type node refers to, through parentheses, `readonly` and arrays. */
  const aliasOfTypeNode = (typeNode: TypeNode | undefined): string | undefined => {
    if (typeNode === undefined) {
      return undefined;
    }
    if (isParenthesizedTypeNode(typeNode) || isTypeOperatorNode(typeNode)) {
      return aliasOfTypeNode(typeNode.type);
    }
    if (isArrayTypeNode(typeNode)) {
      return aliasOfTypeNode(typeNode.elementType);
    }
    if (!isTypeReferenceNode(typeNode)) {
      return undefined;
    }
    let symbol = checker.getSymbolAtLocation(typeNode.typeName);
    if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    const declaration = symbol === undefined ? undefined : declarationOf(symbol);
    return declaration !== undefined && isTypeAliasDeclaration(declaration)
      ? symbol?.name
      : undefined;
  };

  const aliasOfProperty = (node: Node): string | undefined =>
    isPropertySignatureDeclaration(node) || isPropertyDeclaration(node)
      ? aliasOfTypeNode(node.type)
      : undefined;

  /** The name of the type a declaration extends, or of the first member of its intersection. */
  const baseOf = (node: Node): string | undefined => {
    let reference: Node | undefined;
    if (isInterfaceDeclaration(node) || isClassDeclaration(node)) {
      const heritage = node.heritageClauses?.[0]?.types[0];
      reference =
        heritage === undefined
          ? undefined
          : isTypeReferenceNode(heritage)
            ? heritage.typeName
            : heritage.expression;
    } else if (isTypeAliasDeclaration(node)) {
      let typeNode: TypeNode = node.type;
      while (isParenthesizedTypeNode(typeNode)) {
        typeNode = typeNode.type;
      }
      const first = isIntersectionTypeNode(typeNode) ? typeNode.types[0] : undefined;
      reference = first !== undefined && isTypeReferenceNode(first) ? first.typeName : undefined;
    }
    let symbol = reference === undefined ? undefined : checker.getSymbolAtLocation(reference);
    if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    return symbol?.name;
  };

  /** How many types `symbol`'s properties are declared in, itself included. */
  const ancestry = new Map<TsSymbol, number>();
  const ancestryOf = (symbol: TsSymbol): number => {
    let count = ancestry.get(symbol);
    if (count === undefined) {
      const declaring = new Set(
        checker
          .getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol))
          .map((property) => ownerOf(property)),
      );
      declaring.add(symbol);
      count = declaring.size;
      ancestry.set(symbol, count);
    }
    return count;
  };

  const ownerOf = (property: TsSymbol): TsSymbol | undefined => {
    const declaration = declarationOf(property);
    return declaration === undefined ? undefined : declaringTypeOf(declaration);
  };

  /**
   * A type's properties with inherited ones first, the most distant ancestor's
   * first, as XSD extensions put the base type's content before their own.
   */
  const inheritedFirst = (symbol: TsSymbol): readonly TsSymbol[] => {
    const properties = checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol));
    const rank = (property: TsSymbol): number => {
      const owner = ownerOf(property);
      return owner === undefined || owner === symbol ? Number.MAX_SAFE_INTEGER : ancestryOf(owner);
    };
    return properties.toSorted((a, b) => rank(a) - rank(b));
  };

  const describe = (name: string, symbol: TsSymbol, node: Node): TypeModel => {
    const fields: FieldModel[] = [];
    const attributeNames = new Set<string>();
    const elementNames = new Set<string>();
    const singletons = new Set<string>();
    let textReader: "xmlText" | "mixed" | undefined;
    const tag = xmlTags(symbol).find((candidate) => candidate.name === "xmlNamespace");
    const namespace =
      tag === undefined ? undefined : (parseNamespace(tag, node, false) ?? undefined);
    for (const property of inheritedFirst(symbol)) {
      // A class's methods and accessors are behaviour, not content.
      if ((property.flags & (SymbolFlags.Method | SymbolFlags.Accessor)) !== 0) {
        continue;
      }
      const field = fieldOf(property, node, namespace, name);
      if (field === undefined) {
        continue;
      }
      const at = declarationOf(property) ?? node;
      const mixed = field.kind === "choice" && field.text;
      if (field.kind === "text" || mixed) {
        if (textReader !== undefined && (textReader === "mixed" || mixed)) {
          report(
            at,
            "Only one property may read text: use @xmlText or a union with string, not both",
          );
          continue;
        }
        textReader ??= mixed ? "mixed" : "xmlText";
      }
      const singleton = singletonTagOf(field);
      if (singleton !== undefined) {
        if (singletons.has(singleton)) {
          report(at, `Only one ${singleton} property is allowed per type`);
          continue;
        }
        singletons.add(singleton);
      }
      if (field.kind === "attribute") {
        if (field.namespace !== undefined && field.xmlName.includes(":")) {
          report(at, `Prefixed name "${field.xmlName}" cannot be used in a namespace`);
          continue;
        }
        const attributeName = clark({ local: field.xmlName, namespace: field.namespace });
        if (attributeNames.has(attributeName)) {
          report(
            at,
            `Duplicate attribute name "${writeAttributeName(field.namespace, field.xmlName)}"`,
          );
          continue;
        }
        attributeNames.add(attributeName);
      }
      const names = elementNamesOf(field);
      const duplicate = names.find((element) => elementNames.has(clark(element)));
      if (duplicate !== undefined) {
        report(at, `Duplicate element name "${duplicate.local}"`);
        continue;
      }
      for (const element of names) {
        elementNames.add(clark(element));
      }
      const prefixed = [
        ...names,
        ...(field.kind === "list" ? [{ local: field.itemName, namespace: field.namespace }] : []),
      ].find((element) => element.namespace !== undefined && element.local.includes(":"));
      if (prefixed !== undefined) {
        report(at, `Prefixed name "${prefixed.local}" cannot be used in a namespace`);
        continue;
      }
      fields.push(field);
    }
    return {
      name,
      fileName: node.getSourceFile().fileName,
      namespace,
      fields,
      isClass: isClassDeclaration(node),
      base: baseOf(node),
      doc: docOf(symbol),
      annotations: annotationsOf(symbol),
    };
  };

  const aliases: AliasModel[] = [];
  /** With `all`: queues an exported object type, or records a scalar alias. */
  const collect = (statement: Node, symbol: TsSymbol, sourceFile: SourceFile): void => {
    if (
      !exportedNames(sourceFile).has(symbol.name) ||
      ((isInterfaceDeclaration(statement) ||
        isTypeAliasDeclaration(statement) ||
        isClassDeclaration(statement)) &&
        (statement.typeParameters?.length ?? 0) > 0)
    ) {
      return;
    }
    if (isTypeAliasDeclaration(statement)) {
      let typeNode: TypeNode = statement.type;
      while (isParenthesizedTypeNode(typeNode)) {
        typeNode = typeNode.type;
      }
      if (!isTypeLiteralNode(typeNode) && !isIntersectionTypeNode(typeNode)) {
        const type = checker.getDeclaredTypeOfSymbol(symbol);
        const item = arrayElementOf(type);
        const read = item === undefined ? scalarOf(type) : tokensOf(item);
        const scalar = read === undefined ? undefined : literalsInSourceOrder(read, statement.type);
        if (scalar !== undefined) {
          aliases.push({
            name: symbol.name,
            fileName: sourceFile.fileName,
            type: scalar,
            doc: docOf(symbol),
            annotations: annotationsOf(symbol),
          });
        }
        return;
      }
    }
    if (!declarations.has(symbol.name)) {
      declarations.set(symbol.name, statement);
      queue.push({ name: symbol.name, symbol, node: statement });
    }
  };

  for (const file of files) {
    const sourceFile = program.getSourceFile(file);
    if (sourceFile === undefined) {
      diagnostics.push({ file, line: 1, column: 1, message: "File is not part of the program" });
      continue;
    }
    for (const statement of sourceFile.statements) {
      if (
        !isInterfaceDeclaration(statement) &&
        !isTypeAliasDeclaration(statement) &&
        !(isClassDeclaration(statement) && statement.name !== undefined)
      ) {
        continue;
      }
      const name = statement.name;
      if (name === undefined) {
        continue;
      }
      const symbol = checker.getSymbolAtLocation(name);
      if (symbol === undefined) {
        continue;
      }
      const tags = xmlTags(symbol);
      const unknown = tags.find((tag) => !TYPE_TAGS.has(tag.name));
      if (unknown !== undefined) {
        report(statement, `Unknown tag @${unknown.name}`);
        continue;
      }
      const rootTag = tags.find((tag) => tag.name === "xmlRoot");
      if (rootTag === undefined) {
        if (options.all === true) {
          collect(statement, symbol, sourceFile);
        }
        continue;
      }
      const rootName = tagText(rootTag) || symbol.name;
      if (!validName(rootName, statement)) {
        continue;
      }
      if ((statement.typeParameters?.length ?? 0) > 0) {
        report(statement, "Generic types are not supported");
        continue;
      }
      if (!exportedNames(sourceFile).has(symbol.name)) {
        report(statement, `Type '${symbol.name}' must be exported`);
        continue;
      }
      if (!declarations.has(symbol.name)) {
        declarations.set(symbol.name, statement);
        queue.push({ name: symbol.name, symbol, node: statement });
      }
      roots.set(symbol.name, rootName);
    }
  }

  for (let index = 0; index < queue.length; index++) {
    const entry = queue[index];
    if (entry !== undefined) {
      types.set(entry.name, describe(entry.name, entry.symbol, entry.node));
    }
  }

  // A prefix is declared once on the root, so it must mean the same namespace everywhere.
  const prefixes = new Map<string, string>();
  for (const type of types.values()) {
    for (const namespace of namespacesOf(type)) {
      const { prefix, uri } = namespace;
      const bound = prefixes.get(prefix);
      if (bound !== undefined && bound !== uri) {
        const node = declarations.get(type.name);
        if (node !== undefined) {
          report(node, `Prefix "${prefix}" is bound to both "${bound}" and "${uri}"`);
        }
      }
      prefixes.set(prefix, bound ?? uri);
    }
  }
  for (const [typeName, rootName] of roots) {
    const node = declarations.get(typeName);
    if (
      types.get(typeName)?.namespace !== undefined &&
      rootName.includes(":") &&
      node !== undefined
    ) {
      report(node, `Prefixed name "${rootName}" cannot be used in a namespace`);
    }
  }

  const [firstFile] = files;
  if (
    options.all !== true &&
    roots.size === 0 &&
    diagnostics.length === 0 &&
    firstFile !== undefined
  ) {
    diagnostics.push({ file: firstFile, line: 1, column: 1, message: "No @xmlRoot types found" });
  }

  return { model: { types: [...types.values()], aliases, roots }, diagnostics };
}

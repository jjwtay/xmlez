import type { Node, SourceFile } from "typescript/ast";
import { isInterfaceDeclaration, isTypeAliasDeclaration } from "typescript/ast/is";
import {
  SymbolFlags,
  TypeFlags,
  type Checker,
  type JSDocTagInfo,
  type Program,
  type Project,
  type StringLiteralType,
  type Symbol as TsSymbol,
  type Type,
  type TypeReference,
  type UnionType,
} from "typescript/sync";

import type { XmlDocsDiagnostic } from "../types.js";
import type { DocumentModel, FieldModel, ScalarType, TypeModel, ValueType } from "./model.js";

const TYPE_TAGS: ReadonlySet<string> = new Set(["xmlRoot"]);
const PROPERTY_TAGS: ReadonlySet<string> = new Set([
  "xmlAttribute",
  "xmlElement",
  "xmlText",
  "xmlList",
  "xmlItem",
  "xmlIgnore",
]);
const KIND_TAGS: readonly string[] = ["xmlAttribute", "xmlElement", "xmlText", "xmlList"];
const SCALAR_REQUIREMENT = "requires a string, number, boolean or string literal union value";

/** XML names are restricted to an ASCII subset of the XML `QName` production. */
const XML_NAME = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;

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
    return { kind: "enum", values: [type.value] };
  }
  if (isUnion(type)) {
    const members = type.getTypes();
    if (members.every(isStringLiteral)) {
      return { kind: "enum", values: members.map((member) => member.value) };
    }
  }
  return undefined;
}

function tagText(tag: JSDocTagInfo | undefined): string {
  return tag?.text?.trim() ?? "";
}

/** Reads `@xml*` annotations from a program into a {@link DocumentModel}. */
export function extract(program: Program, files: readonly string[]): ExtractResult {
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
    if (!isInterfaceDeclaration(declaration) && !isTypeAliasDeclaration(declaration)) {
      report(node, `Unsupported type '${checker.typeToString(type)}'`);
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
      return scalar;
    }
    if ((type.flags & TypeFlags.Object) !== 0) {
      const name = requireNamedType(type, node);
      return name === undefined ? undefined : { kind: "object", name };
    }
    report(node, `Unsupported type '${checker.typeToString(type)}'`);
    return undefined;
  };

  const fieldOf = (property: TsSymbol, fallback: Node): FieldModel | undefined => {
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
    const base = { property: property.name, optional };

    if (kind === "xmlAttribute" || kind === "xmlText") {
      const scalar = arrayElementOf(type) === undefined ? scalarOf(type) : undefined;
      if (scalar === undefined) {
        report(node, `@${kind} ${SCALAR_REQUIREMENT}`);
        return undefined;
      }
      if (kind === "xmlText") {
        return { ...base, kind: "text", type: scalar };
      }
      return validName(xmlName, node)
        ? { ...base, kind: "attribute", xmlName, type: scalar }
        : undefined;
    }
    const element = arrayElementOf(type);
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
        : { ...base, kind: "list", xmlName, itemName, type: valueType };
    }
    if (!validName(xmlName, node)) {
      return undefined;
    }
    const valueType = valueTypeOf(element ?? type, node);
    return valueType === undefined
      ? undefined
      : { ...base, kind: "element", xmlName, type: valueType, repeated: element !== undefined };
  };

  const describe = (name: string, symbol: TsSymbol, node: Node): TypeModel => {
    const fields: FieldModel[] = [];
    const attributeNames = new Set<string>();
    const elementNames = new Set<string>();
    let hasText = false;
    for (const property of checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol))) {
      const field = fieldOf(property, node);
      if (field === undefined) {
        continue;
      }
      const at = declarationOf(property) ?? node;
      if (field.kind === "text") {
        if (hasText) {
          report(at, "Only one @xmlText property is allowed per type");
          continue;
        }
        hasText = true;
      } else if (field.kind === "attribute") {
        if (attributeNames.has(field.xmlName)) {
          report(at, `Duplicate attribute name "${field.xmlName}"`);
          continue;
        }
        attributeNames.add(field.xmlName);
      } else {
        if (elementNames.has(field.xmlName)) {
          report(at, `Duplicate element name "${field.xmlName}"`);
          continue;
        }
        elementNames.add(field.xmlName);
      }
      fields.push(field);
    }
    return { name, fileName: node.getSourceFile().fileName, fields };
  };

  for (const file of files) {
    const sourceFile = program.getSourceFile(file);
    if (sourceFile === undefined) {
      diagnostics.push({ file, line: 1, column: 1, message: "File is not part of the program" });
      continue;
    }
    for (const statement of sourceFile.statements) {
      if (!isInterfaceDeclaration(statement) && !isTypeAliasDeclaration(statement)) {
        continue;
      }
      const symbol = checker.getSymbolAtLocation(statement.name);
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

  const [firstFile] = files;
  if (roots.size === 0 && diagnostics.length === 0 && firstFile !== undefined) {
    diagnostics.push({ file: firstFile, line: 1, column: 1, message: "No @xmlRoot types found" });
  }

  return { model: { types: [...types.values()], roots }, diagnostics };
}

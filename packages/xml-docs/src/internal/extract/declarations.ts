/** Finds the declarations of types, and requires them to be named and exported. */

import {
  ModifierFlags,
  type Node,
  type SourceFile,
  getCombinedModifierFlags,
} from "typescript/ast";
import {
  isClassDeclaration,
  isInterfaceDeclaration,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isTypeAliasDeclaration,
} from "typescript/ast/is";
import type { Symbol as TsSymbol, Type } from "typescript/sync";
import type { Extraction } from "./state.js";

type DeclarationNode = Node & { readonly typeParameters?: readonly Node[] | undefined };

export function declarationOf(state: Extraction, symbol: TsSymbol): DeclarationNode | undefined {
  return symbol.declarations[0]?.resolve(state.project);
}

export function exportedNames(state: Extraction, sourceFile: SourceFile): ReadonlySet<string> {
  let names = state.exportsByFile.get(sourceFile.fileName);
  if (names === undefined) {
    const moduleSymbol = state.checker.getSymbolAtLocation(sourceFile);
    names = new Set(
      moduleSymbol === undefined
        ? []
        : state.checker.getExportsOfModule(moduleSymbol).map((symbol) => symbol.name),
    );
    state.exportsByFile.set(sourceFile.fileName, names);
  }
  return names;
}

/** The interface or type alias whose body declares `node`. */
export function declaringTypeOf(state: Extraction, node: Node): TsSymbol | undefined {
  for (
    let current: Node | undefined = node.parent;
    current !== undefined;
    current = current.parent
  ) {
    if (isInterfaceDeclaration(current) || isTypeAliasDeclaration(current)) {
      return state.checker.getSymbolAtLocation(current.name);
    }
    if (isClassDeclaration(current)) {
      return current.name === undefined
        ? undefined
        : state.checker.getSymbolAtLocation(current.name);
    }
  }
  return undefined;
}

/**
 * A property as the last type that declares it has it, for its tags, comment
 * and place. When several types of an intersection such as `Base & { … }`
 * declare it, the checker has one property with all of the declarations; an
 * interface or class that redeclares a property has only its own. The type
 * of the property, and whether it is optional, come from the checker's.
 */
export function lastDeclared(state: Extraction, property: TsSymbol): TsSymbol {
  if (property.declarations.length < 2) {
    return property;
  }
  const nodes = property.declarations.map((declaration) => declaration.resolve(state.project));
  const owners = new Set(
    nodes.map((node) => (node === undefined ? undefined : declaringTypeOf(state, node))),
  );
  const last = nodes.at(-1);
  return owners.size > 1 &&
    last !== undefined &&
    (isPropertySignatureDeclaration(last) || isPropertyDeclaration(last))
    ? (state.checker.getSymbolAtLocation(last.name) ?? property)
    : property;
}

/** Checks that a named object type can be imported by generated code, then queues it. */
export function requireNamedType(state: Extraction, type: Type, node: Node): string | undefined {
  const symbol = type.getAliasSymbol() ?? type.getSymbol();
  if (symbol === undefined || symbol.name.startsWith("__")) {
    state.report(
      node,
      "Anonymous object types are not supported; declare a named, exported interface",
    );
    return undefined;
  }
  const declaration = declarationOf(state, symbol);
  if (declaration === undefined) {
    state.report(node, `Unsupported type '${state.checker.typeToString(type)}'`);
    return undefined;
  }
  if ((declaration.typeParameters?.length ?? 0) > 0) {
    state.report(node, "Generic types are not supported");
    return undefined;
  }
  const sourceFile = declaration.getSourceFile();
  if (sourceFile.fileName.endsWith(".d.ts")) {
    state.report(node, `Type '${symbol.name}' must be declared in a source file of the program`);
    return undefined;
  }
  if (
    !isInterfaceDeclaration(declaration) &&
    !isTypeAliasDeclaration(declaration) &&
    !isClassDeclaration(declaration)
  ) {
    state.report(node, `Unsupported type '${state.checker.typeToString(type)}'`);
    return undefined;
  }
  if (
    isClassDeclaration(declaration) &&
    (getCombinedModifierFlags(declaration) & ModifierFlags.Abstract) !== 0
  ) {
    state.report(node, `Class '${symbol.name}' is abstract and cannot be constructed`);
    return undefined;
  }
  if (!exportedNames(state, sourceFile).has(symbol.name)) {
    state.report(node, `Type '${symbol.name}' must be exported`);
    return undefined;
  }
  const known = state.declarations.get(symbol.name);
  if (known === undefined) {
    state.declarations.set(symbol.name, declaration);
    state.queue.push({ name: symbol.name, symbol, node: declaration });
  } else if (known.pos !== declaration.pos || known.getSourceFile() !== sourceFile) {
    state.report(node, `Duplicate type name '${symbol.name}'`);
    return undefined;
  }
  return symbol.name;
}

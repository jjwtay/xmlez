/** Base types, and properties ordered with inherited ones first. */

import type { Node, TypeNode } from "typescript/ast";
import {
  isClassDeclaration,
  isInterfaceDeclaration,
  isIntersectionTypeNode,
  isParenthesizedTypeNode,
  isTypeAliasDeclaration,
  isTypeReferenceNode,
} from "typescript/ast/is";
import { type Symbol as TsSymbol, SymbolFlags } from "typescript/sync";
import { declarationOf, declaringTypeOf } from "./declarations.js";
import type { Extraction } from "./state.js";

/** The name of the type a declaration extends, or of the first member of its intersection. */
export function baseOf(state: Extraction, node: Node): string | undefined {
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
  let symbol = reference === undefined ? undefined : state.checker.getSymbolAtLocation(reference);
  if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
    symbol = state.checker.getAliasedSymbol(symbol);
  }
  return symbol?.name;
}

function ownerOf(state: Extraction, property: TsSymbol): TsSymbol | undefined {
  const declaration = declarationOf(state, property);
  return declaration === undefined ? undefined : declaringTypeOf(state, declaration);
}

/** How many types `symbol`'s properties are declared in, itself included. */
function ancestryOf(state: Extraction, symbol: TsSymbol): number {
  let count = state.ancestry.get(symbol);
  if (count === undefined) {
    const declaring = new Set(
      state.checker
        .getPropertiesOfType(state.checker.getDeclaredTypeOfSymbol(symbol))
        .map((property) => ownerOf(state, property)),
    );
    declaring.add(symbol);
    count = declaring.size;
    state.ancestry.set(symbol, count);
  }
  return count;
}

/**
 * A type's properties with inherited ones first, the most distant ancestor's
 * first, as XSD extensions put the base type's content before their own.
 */
export function inheritedFirst(state: Extraction, symbol: TsSymbol): readonly TsSymbol[] {
  const properties = state.checker.getPropertiesOfType(
    state.checker.getDeclaredTypeOfSymbol(symbol),
  );
  const rank = (property: TsSymbol): number => {
    const owner = ownerOf(state, property);
    return owner === undefined || owner === symbol
      ? Number.MAX_SAFE_INTEGER
      : ancestryOf(state, owner);
  };
  return properties.toSorted((a, b) => rank(a) - rank(b));
}

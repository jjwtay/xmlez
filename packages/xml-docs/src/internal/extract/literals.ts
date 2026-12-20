/** String literal unions in the order they are written. */

import type { TypeNode } from "typescript/ast";
import {
  isArrayTypeNode,
  isLiteralTypeNode,
  isParenthesizedTypeNode,
  isStringLiteral as isStringLiteralNode,
  isTypeAliasDeclaration,
  isTypeOperatorNode,
  isTypeReferenceNode,
  isUnionTypeNode,
} from "typescript/ast/is";
import { SymbolFlags } from "typescript/sync";
import type { ScalarType } from "../model.js";
import { declarationOf } from "./declarations.js";
import type { Extraction } from "./state.js";

/**
 * The string literals of a type as written, following aliases: the checker
 * orders union members by when each literal type was first created.
 */
function literalOrder(state: Extraction, typeNode: TypeNode | undefined, depth = 0): string[] {
  if (typeNode === undefined || depth > 16) {
    return [];
  }
  if (isParenthesizedTypeNode(typeNode) || isTypeOperatorNode(typeNode)) {
    return literalOrder(state, typeNode.type, depth);
  }
  if (isArrayTypeNode(typeNode)) {
    return literalOrder(state, typeNode.elementType, depth);
  }
  if (isUnionTypeNode(typeNode)) {
    return typeNode.types.flatMap((member) => literalOrder(state, member, depth));
  }
  if (isLiteralTypeNode(typeNode)) {
    return isStringLiteralNode(typeNode.literal) ? [typeNode.literal.text] : [];
  }
  if (isTypeReferenceNode(typeNode)) {
    let symbol = state.checker.getSymbolAtLocation(typeNode.typeName);
    if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
      symbol = state.checker.getAliasedSymbol(symbol);
    }
    const declaration = symbol === undefined ? undefined : declarationOf(state, symbol);
    if (declaration !== undefined && isTypeAliasDeclaration(declaration)) {
      return literalOrder(state, declaration.type, depth + 1);
    }
    // `Array<T>`, `ReadonlyArray<T>`
    return literalOrder(state, typeNode.typeArguments?.[0], depth + 1);
  }
  return [];
}

/** A scalar whose string literals are in source order, when its type node is known. */
export function literalsInSourceOrder(
  state: Extraction,
  scalar: ScalarType,
  typeNode: TypeNode | undefined,
): ScalarType {
  if (scalar.kind === "tokens") {
    return { ...scalar, item: literalsInSourceOrder(state, scalar.item, typeNode) };
  }
  if (scalar.kind !== "enum") {
    return scalar;
  }
  const order = literalOrder(state, typeNode);
  const position = (value: string): number => {
    const index = order.indexOf(value);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return { ...scalar, values: scalar.values.toSorted((a, b) => position(a) - position(b)) };
}

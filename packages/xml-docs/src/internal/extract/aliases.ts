/** The alias a property's type refers to. */

import type { Node, TypeNode } from "typescript/ast";
import {
  isArrayTypeNode,
  isParenthesizedTypeNode,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isTypeAliasDeclaration,
  isTypeOperatorNode,
  isTypeReferenceNode,
} from "typescript/ast/is";
import { SymbolFlags } from "typescript/sync";
import { declarationOf } from "./declarations.js";
import type { Extraction } from "./state.js";

/** The type alias a type node refers to, through parentheses, `readonly` and arrays. */
function aliasOfTypeNode(state: Extraction, typeNode: TypeNode | undefined): string | undefined {
  if (typeNode === undefined) {
    return undefined;
  }
  if (isParenthesizedTypeNode(typeNode) || isTypeOperatorNode(typeNode)) {
    return aliasOfTypeNode(state, typeNode.type);
  }
  if (isArrayTypeNode(typeNode)) {
    return aliasOfTypeNode(state, typeNode.elementType);
  }
  if (!isTypeReferenceNode(typeNode)) {
    return undefined;
  }
  let symbol = state.checker.getSymbolAtLocation(typeNode.typeName);
  if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
    symbol = state.checker.getAliasedSymbol(symbol);
  }
  const declaration = symbol === undefined ? undefined : declarationOf(state, symbol);
  return declaration !== undefined && isTypeAliasDeclaration(declaration)
    ? symbol?.name
    : undefined;
}

export function aliasOfProperty(state: Extraction, node: Node): string | undefined {
  return isPropertySignatureDeclaration(node) || isPropertyDeclaration(node)
    ? aliasOfTypeNode(state, node.type)
    : undefined;
}

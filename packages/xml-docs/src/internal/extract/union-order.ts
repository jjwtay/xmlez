/** Union members in the order they are written. */

import type { Node, TypeNode } from "typescript/ast";
import {
  isArrayTypeNode,
  isParenthesizedTypeNode,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isTypeAliasDeclaration,
  isTypeOperatorNode,
  isTypeReferenceNode,
  isUnionTypeNode,
} from "typescript/ast/is";
import { SymbolFlags, type Type } from "typescript/sync";
import { declarationOf } from "./declarations.js";
import type { Extraction } from "./state.js";

/**
 * The member type nodes of the union a property is declared with, in source
 * order (the checker orders union members by its own type ids). Follows
 * parentheses, `readonly`, arrays and type aliases.
 */
function unionMemberNodes(
  state: Extraction,
  typeNode: TypeNode | undefined,
  depth = 0,
): readonly TypeNode[] {
  if (typeNode === undefined || depth > 8) {
    return [];
  }
  if (isParenthesizedTypeNode(typeNode) || isTypeOperatorNode(typeNode)) {
    return unionMemberNodes(state, typeNode.type, depth + 1);
  }
  if (isArrayTypeNode(typeNode)) {
    return unionMemberNodes(state, typeNode.elementType, depth + 1);
  }
  if (isUnionTypeNode(typeNode)) {
    return typeNode.types;
  }
  if (isTypeReferenceNode(typeNode)) {
    const [argument] = typeNode.typeArguments ?? [];
    if (argument !== undefined) {
      return unionMemberNodes(state, argument, depth + 1);
    }
    let symbol = state.checker.getSymbolAtLocation(typeNode.typeName);
    if (symbol !== undefined && (symbol.flags & SymbolFlags.Alias) !== 0) {
      symbol = state.checker.getAliasedSymbol(symbol);
    }
    const declaration = symbol === undefined ? undefined : declarationOf(state, symbol);
    if (declaration !== undefined && isTypeAliasDeclaration(declaration)) {
      return unionMemberNodes(state, declaration.type, depth + 1);
    }
  }
  return [];
}

export function inSourceOrder(
  state: Extraction,
  members: readonly Type[],
  property: Node,
): readonly Type[] {
  const typeNode =
    isPropertySignatureDeclaration(property) || isPropertyDeclaration(property)
      ? property.type
      : undefined;
  const order = unionMemberNodes(state, typeNode).map(
    (node) => state.checker.getTypeFromTypeNode(node).id,
  );
  const position = (type: Type): number => {
    const index = order.indexOf(type.id);
    return index === -1 ? order.length : index;
  };
  return members.toSorted((a, b) => position(a) - position(b));
}

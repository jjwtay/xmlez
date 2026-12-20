/** Collects a file's exported types and scalar aliases. */

import type { Node, SourceFile, TypeNode } from "typescript/ast";
import {
  isClassDeclaration,
  isInterfaceDeclaration,
  isIntersectionTypeNode,
  isParenthesizedTypeNode,
  isTypeAliasDeclaration,
  isTypeLiteralNode,
} from "typescript/ast/is";
import type { Symbol as TsSymbol } from "typescript/sync";
import { scalarOf, tokensOf } from "./scalars.js";
import { annotationsOf, docOf } from "./jsdoc.js";
import { exportedNames } from "./declarations.js";
import { literalsInSourceOrder } from "./literals.js";
import { arrayElementOf } from "./arrays.js";
import type { Extraction } from "./state.js";

/** With `all`: queues an exported object type, or records a scalar alias. */
export function collect(
  state: Extraction,
  statement: Node,
  symbol: TsSymbol,
  sourceFile: SourceFile,
): void {
  if (
    !exportedNames(state, sourceFile).has(symbol.name) ||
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
      const type = state.checker.getDeclaredTypeOfSymbol(symbol);
      const item = arrayElementOf(state, type);
      const read = item === undefined ? scalarOf(type) : tokensOf(item);
      const scalar =
        read === undefined ? undefined : literalsInSourceOrder(state, read, statement.type);
      if (scalar !== undefined) {
        state.aliases.push({
          name: symbol.name,
          fileName: sourceFile.fileName,
          type: scalar,
          doc: docOf(state, symbol),
          annotations: annotationsOf(state, symbol),
        });
      }
      return;
    }
  }
  if (!state.declarations.has(symbol.name)) {
    state.declarations.set(symbol.name, statement);
    state.queue.push({ name: symbol.name, symbol, node: statement });
  }
}

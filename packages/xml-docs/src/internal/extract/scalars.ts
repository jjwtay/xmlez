/** Recognizes scalar types: strings, numbers, bigints, booleans and string literal unions. */

import type { Node, TypeNode } from "typescript/ast";
import { isPropertyDeclaration, isPropertySignatureDeclaration } from "typescript/ast/is";
import {
  type StringLiteralType,
  type Type,
  TypeFlags,
  type UnionType,
  isIntersectionType,
} from "typescript/sync";
import type { ScalarType } from "../model.js";

export function isUnion(type: Type): type is UnionType {
  return (type.flags & TypeFlags.Union) !== 0;
}

export function isStringLiteral(type: Type): type is StringLiteralType {
  return (type.flags & TypeFlags.StringLiteral) !== 0;
}

/** An object type, or an intersection of object types such as `Base & { … }`. */
export function isObject(type: Type): boolean {
  if ((type.flags & TypeFlags.Object) !== 0) {
    return true;
  }
  return isIntersectionType(type) && type.getTypes().every(isObject);
}

export function scalarOf(type: Type): ScalarType | undefined {
  if ((type.flags & TypeFlags.String) !== 0) {
    return { kind: "string" };
  }
  if ((type.flags & TypeFlags.Number) !== 0) {
    return { kind: "number" };
  }
  if ((type.flags & TypeFlags.BigInt) !== 0) {
    return { kind: "bigint" };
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
    const bigints = members.filter((member) => (member.flags & TypeFlags.BigInt) !== 0);
    if (
      literals.length > 0 &&
      literals.length + numbers.length + bigints.length === members.length &&
      (numbers.length === 0 || bigints.length === 0)
    ) {
      return {
        kind: "enum",
        values: literals.map((member) => member.value),
        allowNumber: numbers.length > 0,
        ...(bigints.length > 0 ? { allowBigint: true } : {}),
      };
    }
  }
  return undefined;
}

/** A list of scalar items; nested arrays are not lists. */
export function tokensOf(item: Type): ScalarType | undefined {
  const scalar = scalarOf(item);
  return scalar === undefined ? undefined : { kind: "tokens", item: scalar };
}

/** The type written on a property, if any. */
export function typeNodeOf(node: Node): TypeNode | undefined {
  return isPropertySignatureDeclaration(node) || isPropertyDeclaration(node)
    ? node.type
    : undefined;
}

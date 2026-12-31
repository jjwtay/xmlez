/** JSON values as code for object types and their properties. */

import type {
  ChoiceField,
  ElementField,
  FieldModel,
  ListField,
  TypeModel,
  TypedField,
  ValueType,
} from "../model.js";
import { Misfit, missing, wrongType } from "./misfit.js";
import { nodeCode, stringsCode } from "./nodes.js";
import { scalarCode } from "./scalars.js";
import {
  type JsonObject,
  arrayCode,
  isJsonObject,
  objectCode,
  own,
  requireObject,
} from "./values.js";

/** The types that an object can have, and how code refers to them. */
export interface TypeContext {
  readonly types: ReadonlyMap<string, TypeModel>;
  readonly typeRef: (typeName: string) => string;
}

/** The value of a property that can be only one, such as a kind. */
function constantCode(expected: string | true, value: unknown, path: string): string {
  if (value !== expected) {
    throw wrongType(path, JSON.stringify(expected), value);
  }
  return JSON.stringify(expected);
}

/** An object as code for a type: an instance when it is a class, with its kind filled in. */
function typeCode(name: string, value: unknown, path: string, context: TypeContext): string {
  const type = context.types.get(name);
  const object = requireObject(value, path);
  const fields = type?.fields ?? [];
  const extra = Object.keys(object).find(
    (property) => !fields.some((field) => field.property === property),
  );
  if (extra !== undefined) {
    throw new Misfit(
      path,
      `has the property ${JSON.stringify(extra)}, which ${name} does not have`,
    );
  }
  const literal = objectCode(
    fields.flatMap((field) => {
      const { property } = field;
      if (Object.hasOwn(object, property)) {
        const code = fieldCode(field, object[property], `${path}/${property}`, context);
        return [[property, code] as const];
      }
      if (field.kind === "kind") {
        return [[property, JSON.stringify(field.value)] as const];
      }
      if (!field.optional) {
        throw missing(path, property);
      }
      return [];
    }),
  );
  return type?.isClass === true ? `new ${context.typeRef(name)}(${literal})` : literal;
}

function valueCode(type: ValueType, value: unknown, path: string, context: TypeContext): string {
  return type.kind === "object"
    ? typeCode(type.name, value, path, context)
    : scalarCode(type, value, path);
}

/** The code for the first of some types that an object fits, which are told apart by a namespace. */
function firstFit(
  names: readonly string[],
  value: JsonObject,
  path: string,
  context: TypeContext,
): string {
  let failure: Misfit | undefined;
  for (const name of names) {
    try {
      return typeCode(name, value, path, context);
    } catch (error) {
      if (!(error instanceof Misfit)) {
        throw error;
      }
      failure ??= error;
    }
  }
  throw failure ?? new Misfit(path, "does not fit a type of the union");
}

const oneOf = (values: readonly string[]): string =>
  `one of ${[...new Set(values)].map((value) => JSON.stringify(value)).join(", ")}`;

/** One element, which can be nil. */
function elementCode(
  field: ElementField | TypedField,
  value: unknown,
  path: string,
  context: TypeContext,
): string {
  if (value === null && field.nillable) {
    return "null";
  }
  // No other member of the union has the property.
  if (field.nil !== undefined && isJsonObject(value) && Object.hasOwn(value, field.nil.property)) {
    return typeCode(field.nil.typeName, value, path, context);
  }
  if (field.kind === "element") {
    return valueCode(field.type, value, path, context);
  }
  const object = requireObject(value, path);
  const type = own(object, field.discriminant);
  if (type === undefined && field.fallback !== undefined) {
    return typeCode(field.fallback, object, path, context);
  }
  if (type === undefined) {
    throw missing(path, field.discriminant);
  }
  const members = field.members.filter((member) => member.value === type);
  if (members.length === 0) {
    const values = field.members.map((member) => member.value);
    throw wrongType(`${path}/${field.discriminant}`, oneOf(values), type);
  }
  return firstFit(
    members.map(({ typeName }) => typeName),
    object,
    path,
    context,
  );
}

/** One member of a union that `@xmlKind` tells apart, or a text in mixed content. */
function memberCode(
  field: ChoiceField,
  value: unknown,
  path: string,
  context: TypeContext,
): string {
  if (field.text && typeof value === "string") {
    return JSON.stringify(value);
  }
  const object = requireObject(value, path);
  const kinds = new Set(field.members.map((member) => member.kind));
  const [only] = kinds;
  const kind = own(object, field.discriminant) ?? (kinds.size === 1 ? only : undefined);
  if (kind === undefined) {
    throw missing(path, field.discriminant);
  }
  const sameKind = field.members.filter((member) => member.kind === kind);
  if (sameKind.length === 0) {
    throw wrongType(`${path}/${field.discriminant}`, oneOf([...kinds]), kind);
  }
  const nil = sameKind.filter(
    (member) => member.nil !== undefined && Object.hasOwn(object, member.nil),
  );
  const others = sameKind.filter((member) => member.nil === undefined);
  const typed = others.filter(({ xsiType }) => {
    const type = xsiType === undefined ? undefined : own(object, xsiType.property);
    return type === undefined ? xsiType?.optional !== false : type === xsiType?.value;
  });
  const members = [nil, typed, others, sameKind].find((candidates) => candidates.length > 0) ?? [];
  return firstFit(
    members.map(({ typeName }) => typeName),
    object,
    path,
    context,
  );
}

function listCode(field: ListField, value: unknown, path: string, context: TypeContext): string {
  return arrayCode(value, path, (item, at) => valueCode(field.type, item, at, context));
}

/** A JSON value as code for a property. Throws a `Misfit` when it does not fit. */
export function fieldCode(
  field: FieldModel,
  value: unknown,
  path: string,
  context: TypeContext,
): string {
  switch (field.kind) {
    case "kind":
    case "typeName":
      return constantCode(field.value, value, path);
    case "nil":
      return constantCode(true, value, path);
    case "attribute":
    case "text":
      return scalarCode(field.type, value, path);
    case "element":
    case "typed":
      return field.repeated
        ? arrayCode(value, path, (item, at) => elementCode(field, item, at, context))
        : elementCode(field, value, path, context);
    case "choice":
      return field.repeated || field.text
        ? arrayCode(value, path, (item, at) => memberCode(field, item, at, context))
        : memberCode(field, value, path, context);
    case "list":
      return listCode(field, value, path, context);
    case "any":
      return arrayCode(value, path, nodeCode);
    case "anyAttribute":
      return stringsCode(value, path);
  }
}

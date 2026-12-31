/** Which types a reader can leave out for an unknown member, for the `unknownMembers` read option. */

import { type FieldModel, type TypeModel, namespacesOf } from "../model.js";
import type { EmitContext } from "./context.js";
import { namesOf } from "./names.js";

/** A field for one element that has to be there. */
type SingleField = FieldModel & { readonly kind: "element" | "typed" | "choice" };

function isRequiredSingle(field: FieldModel): field is SingleField {
  return (
    (field.kind === "element" || field.kind === "typed" || field.kind === "choice") &&
    !field.optional &&
    !field.repeated
  );
}

/** Whether the tag of a field counts: `@xmlAny` keeps every element, so that none is unknown. */
export function isOpen(type: TypeModel, field: FieldModel): boolean {
  return (
    isRequiredSingle(field) &&
    field.openGroup === true &&
    !type.fields.some((other) => other.kind === "any")
  );
}

/** Whether a field needs a value of a type that can be left out, and so takes its own type along. */
export function takesAlong(field: FieldModel, openTypes: ReadonlySet<string>): boolean {
  if (!isRequiredSingle(field)) {
    return false;
  }
  return field.kind === "element"
    ? field.type.kind === "object" && openTypes.has(field.type.name)
    : field.members.some((member) => openTypes.has(member.typeName));
}

/** The types whose reader can throw an `UnknownMemberError`: with a tag, or around one of them. */
export function openTypesOf(types: readonly TypeModel[]): ReadonlySet<string> {
  const open = new Set<string>();
  let size: number;
  do {
    size = open.size;
    for (const type of types) {
      if (type.fields.some((field) => isOpen(type, field) || takesAlong(field, open))) {
        open.add(type.name);
      }
    }
  } while (open.size > size);
  return open;
}

/** The namespaces that have a name in the module. An unknown element in another one is foreign. */
export function emitKnownNamespaces(types: readonly TypeModel[]): string {
  const uris = new Set(types.flatMap(namespacesOf).map((namespace) => namespace.uri));
  return `const KNOWN_NAMESPACES: readonly string[] = ${JSON.stringify([...uris])};`;
}

/**
 * An expression for a value with the tag: `single`, or when it is missing an
 * error, which is thrown unless the type is to be left out. With `hasDefault` it
 * is also thrown when errors are reported, and the default is used instead.
 */
export function openMember(
  single: string,
  path: string,
  members: readonly string[],
  consumed: readonly string[],
  hasDefault: boolean,
  context: EmitContext,
): string {
  return `openMember(${single}, children, ${path}, ${namesOf(members, context)}, ${namesOf(consumed, context)}, options${hasDefault ? ", true" : ""})`;
}

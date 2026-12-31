/** Emits a type's reader function. */

import {
  type FieldModel,
  type FilledField,
  type TypeModel,
  XSI_NAMESPACE,
  elementNamesOf,
} from "../model.js";
import { defaultOf } from "./defaults.js";
import {
  declaredAttributes,
  mayBeAbsent,
  neededElementReader,
  optionalElementReader,
} from "./empty.js";
import { emitReaders } from "./members.js";
import { isOpen, openMember, takesAlong } from "./open-groups.js";
import { uses } from "./usage.js";
import { key, nameKey, nameOf, namesOf, readName, writeName } from "./names.js";
import { blankAwareReader, elementReader, rejectsBlank, scalarReader } from "./scalars.js";
import type { EmitContext } from "./context.js";

/** Names the parameters of a reader, prefixing those the body does not use with `_`. */
function parameters(body: string): string {
  const name = (parameter: string): string => (uses(body, parameter) ? parameter : `_${parameter}`);
  return [
    `${name("element")}: XmlElement`,
    `${name("path")}: string`,
    `${name("scope")}: Scope`,
    `${name("options")}: Reading`,
  ]
    .map((parameter) => `  ${parameter},\n`)
    .join("");
}

/**
 * The readers of a union's members, and the type they read. An empty element
 * can be left out unless the field requires exactly one.
 */
function memberReaders(
  field: FieldModel & { readonly kind: "typed" | "choice" },
  members: readonly { readonly typeName: string }[],
  context: EmitContext,
): {
  readonly reader: (typeName: string) => string;
  readonly union: string;
  readonly mayBeAbsent: boolean;
} {
  const canLeaveOut = field.optional || field.repeated;
  const absent =
    canLeaveOut &&
    members.some((member) => mayBeAbsent({ kind: "object", name: member.typeName }, context));
  return {
    reader: (name) =>
      canLeaveOut
        ? optionalElementReader({ kind: "object", name }, context)
        : neededElementReader({ kind: "object", name }, context),
    union: [
      ...members.map((member) => context.typeRef(member.typeName)),
      ...(absent ? ["undefined"] : []),
      ...(takesAlong(field, context.openTypes) ? ["UnknownMemberError"] : []),
    ].join(" | "),
    mayBeAbsent: absent,
  };
}

/** A reader that also reads the nil element: as `null`, or as the type for it. */
function nilAware(
  field: FieldModel & { kind: "element" | "typed" },
  read: string,
  union: string,
  context: EmitContext,
): string {
  if (field.nil !== undefined) {
    const { typeName } = field.nil;
    const reader = elementReader({ kind: "object", name: typeName });
    return `nilOr<${union} | ${context.typeRef(typeName)}>(${reader}, ${read})`;
  }
  return field.nillable ? `nillable(${read})` : read;
}

/** The names of the elements that a field reads. */
function elementsOf(field: FieldModel): readonly string[] {
  return elementNamesOf(field).map(({ namespace, local }) => readName(namespace, local));
}

/** The types of a field for one element, for a call that reads or makes an object of them. */
function objectTypes(field: FilledField, context: EmitContext): readonly string[] {
  if (field.kind === "choice") {
    return field.members.map((member) => context.typeRef(member.typeName));
  }
  if (field.kind === "attribute" || field.type.kind !== "object") {
    return [];
  }
  return [
    context.typeRef(field.type.name),
    ...(field.nil === undefined ? [] : [context.typeRef(field.nil.typeName)]),
    ...(field.nillable ? ["null"] : []),
  ];
}

/** `read`, or else what fills it in when errors are reported: an `@xmlDefault` or `@default`. */
function filled(
  field: FilledField,
  read: string,
  value: string,
  place: string,
  canBeUnknown: boolean,
  context: EmitContext,
): string {
  // The members of a union that can be filled in are for the same element.
  const [{ local, namespace } = { local: "", namespace: undefined }] =
    field.kind === "attribute"
      ? [{ local: field.xmlName, namespace: field.namespace }]
      : elementNamesOf(field);
  const path = `path + ${JSON.stringify(field.kind === "choice" ? `/${local}` : place)}`;
  const name = nameOf(readName(namespace, local), context);
  const types = objectTypes(field, context);
  if (types.length === 0) {
    return `orDefault((options) => ${read}, ${path}, ${name}, ${value}, options)`;
  }
  const helper = canBeUnknown ? "orFilledUnlessKnown" : "orFilled";
  return `${helper}<${types.join(" | ")}>((options) => ${read}, ${path}, ${name}, () => (${value}), options)`;
}

/** A single value that has to be there, or else its default when errors are reported. */
function requiredField(
  field: FieldModel,
  single: string,
  place: string,
  context: EmitContext,
  open?: { readonly members: readonly string[]; readonly consumed: readonly string[] },
): string {
  const path = place === "" ? "path" : `path + ${JSON.stringify(place)}`;
  const value = defaultOf(field, context);
  const read =
    open === undefined
      ? `required(${single}, ${path})`
      : openMember(single, path, open.members, open.consumed, value !== undefined, context);
  if (
    value === undefined ||
    (field.kind !== "attribute" && field.kind !== "element" && field.kind !== "choice")
  ) {
    return read;
  }
  const canBeUnknown = open !== undefined || takesAlong(field, context.openTypes);
  return filled(field, read, value, place, canBeUnknown, context);
}

/** What a nil type says with its property for `@xmlNil`, and its writer writes by itself. */
const XSI_NIL = readName(XSI_NAMESPACE, "nil");

/** Whether something reads the type without a look at `xsi:nil`: a root, or a property of this type alone. */
function readAsIs({ name }: TypeModel, { roots, types }: EmitContext): boolean {
  return (
    roots.has(name) ||
    [...types.values()].some(({ fields }) =>
      fields.some(
        (field) =>
          (field.kind === "element" || field.kind === "list") &&
          field.type.kind === "object" &&
          field.type.name === name,
      ),
    )
  );
}

/**
 * Tells of the `xsi:type` of a nil element, unless the object has it: as an
 * attribute, or as the type that `@xmlType` names.
 */
function reportNilType(type: TypeModel, context: EmitContext): readonly string[] {
  if (
    !type.fields.some((field) => field.kind === "nil") ||
    type.fields.some((field) => field.kind === "anyAttribute") ||
    declaredAttributes(type).includes(readName(XSI_NAMESPACE, "type"))
  ) {
    return [];
  }
  const named = type.fields.find((field) => field.kind === "typeName");
  const conditions = [
    ...(readAsIs(type, context) ? ["isNil(element, scope, options)"] : []),
    ...(named === undefined
      ? []
      : [
          `xsiTypeOf(element, scope, options) !== ${nameOf(readName(named.namespace, named.value), context)}`,
        ]),
  ];
  const report = "reportXsiType(element, path, scope, options);";
  return conditions.length === 0
    ? [`    ${report}`]
    : [`    if (${conditions.join(" && ")}) {`, `      ${report}`, "    }"];
}

export function emitRead(type: TypeModel, context: EmitContext): string {
  /** Reads the attributes that are kept. */
  const kept: string[] = [];
  const lines: string[] = [];
  /** Leaves the type out for an unknown member, after everything in it is read. */
  const unknown: string[] = [];
  const entries: string[] = [];
  const consumed = type.fields.flatMap(elementsOf);
  /** For the readers of a property with `@xmlOpenGroup`. */
  const openIn = (field: FieldModel) =>
    isOpen(type, field) ? { members: elementsOf(field), consumed } : undefined;
  const attributes = declaredAttributes(type);
  const qualifiedAttributes = type.fields.some(
    (field) => field.kind === "attribute" && field.namespace !== undefined,
  );
  const isNilType = type.fields.some((field) => field.kind === "nil");
  const hasText = type.fields.some(
    (field) => field.kind === "text" || (field.kind === "choice" && field.text),
  );

  // Below an element that keeps its attributes, the declarations among them are kept.
  const keeper = type.fields.findIndex((field) => field.kind === "anyAttribute");
  const scope = keeper === -1 || consumed.length === 0 ? "scope" : "keptScope";

  /** Whether `defined` leaves the absent properties out. It cannot copy one named `__proto__`. */
  const leavesOut =
    type.fields.some((field) => field.optional) &&
    !type.fields.some((field) => field.property === "__proto__");

  type.fields.forEach((field, index) => {
    const variable = `v${index}`;
    let expression: string;
    // The value, or undefined when the property is left out.
    let value = variable;
    // The readers of a single value are told when one is needed.
    const last = field.optional ? "options" : "options, true";
    switch (field.kind) {
      case "kind":
        entries.push(`    ${key(field.property)}: ${JSON.stringify(field.value)},`);
        return;
      case "nil":
        entries.push(`    ${key(field.property)}: true,`);
        return;
      case "typeName":
        if (!field.optional) {
          entries.push(`    ${key(field.property)}: ${JSON.stringify(field.value)},`);
          return;
        }
        expression = `xsiTypeOf(element, scope, options) === ${nameOf(readName(field.namespace, field.value), context)} ? ${JSON.stringify(field.value)} : undefined`;
        break;
      case "typed": {
        const members = memberReaders(field, field.members, context);
        const readers = field.members.map(
          (member) =>
            `${nameKey(readName(member.namespace, member.value), context)}: ${members.reader(member.typeName)}`,
        );
        const fallback =
          field.fallback === undefined ? "undefined" : members.reader(field.fallback);
        const byType = `byXsiType<${members.union}>(${fallback}, { ${readers.join(", ")} })`;
        const reader = nilAware(field, byType, members.union, context);
        const name = nameOf(readName(field.namespace, field.xmlName), context);
        if (field.repeated) {
          expression = `many(children, path, ${name}, ${reader}, options)`;
          if (members.mayBeAbsent) {
            expression = `present(${expression})`;
          }
          value = `filled(${variable})`;
        } else {
          expression = `one(children, path, ${name}, ${reader}, ${last})`;
          if (!field.optional) {
            expression = requiredField(
              field,
              expression,
              `/${field.xmlName}`,
              context,
              openIn(field),
            );
          }
        }
        break;
      }
      case "attribute":
        expression =
          field.namespace === undefined
            ? `attribute(element, ${JSON.stringify(field.xmlName)}, path, ${blankAwareReader(field.type)}, ${last})`
            : `qualifiedAttribute(element, scope, ${nameOf(readName(field.namespace, field.xmlName), context)}, path + ${JSON.stringify(`/@${writeName(field.namespace, field.xmlName)}`)}, ${blankAwareReader(field.type)}, ${last})`;
        if (!field.optional) {
          expression = requiredField(
            field,
            expression,
            `/@${writeName(field.namespace, field.xmlName)}`,
            context,
          );
        }
        break;
      case "anyAttribute":
        if (isNilType) {
          expression = `otherQualifiedAttributes(element, scope, ${namesOf([...attributes, XSI_NIL], context)}, options)`;
        } else {
          expression = qualifiedAttributes
            ? `otherQualifiedAttributes(element, scope, ${namesOf(attributes, context)}, options)`
            : `otherAttributes(element, scope, ${namesOf(attributes, context)})`;
        }
        value = `Object.keys(${variable}).length === 0 ? undefined : ${variable}`;
        break;
      case "text":
        if (field.optional) {
          expression = `optionalText(element, path, ${blankAwareReader(field.type)}, options)`;
        } else if (rejectsBlank(field.type)) {
          expression = `required(${blankAwareReader(field.type)}(textOf(element), path, options), path)`;
        } else {
          expression = `${scalarReader(field.type)}(textOf(element), path, options)`;
        }
        break;
      case "any":
        expression = `rawChildren(element, children, scope, ${namesOf(consumed, context)}, ${String(!hasText)})`;
        value = `filled(${variable})`;
        break;
      case "element": {
        const name = nameOf(readName(field.namespace, field.xmlName), context);
        const read =
          field.optional || field.repeated
            ? optionalElementReader(field.type, context)
            : neededElementReader(field.type, context);
        const absent = (field.optional || field.repeated) && mayBeAbsent(field.type, context);
        const own = field.type.kind === "object" ? context.typeRef(field.type.name) : "";
        const union = [
          own,
          ...(absent ? ["undefined"] : []),
          ...(takesAlong(field, context.openTypes) ? ["UnknownMemberError"] : []),
        ].join(" | ");
        const reader = nilAware(field, read, union, context);
        if (field.repeated) {
          expression = `many(children, path, ${name}, ${reader}, options)`;
          if (mayBeAbsent(field.type, context)) {
            expression = `present(${expression})`;
          }
          value = `filled(${variable})`;
        } else {
          expression = `one(children, path, ${name}, ${reader}, ${last})`;
          if (!field.optional) {
            expression = requiredField(
              field,
              expression,
              `/${field.xmlName}`,
              context,
              openIn(field),
            );
          }
        }
        break;
      }
      case "list": {
        const items = `many(list, listPath, ${nameOf(readName(field.namespace, field.itemName), context)}, ${optionalElementReader(field.type, context)}, options)`;
        const reader = `listElement(${nameOf(readName(field.namespace, field.itemName), context)}, (list, listPath, options) => ${mayBeAbsent(field.type, context) ? `present(${items})` : items})`;
        expression = `one(children, path, ${nameOf(readName(field.namespace, field.xmlName), context)}, ${reader}, options)`;
        if (!field.optional) {
          expression = `${expression} ?? []`;
        }
        break;
      }
      case "choice": {
        const members = memberReaders(field, field.members, context);
        const readers = emitReaders(field.members, members.union, members.reader, context);
        if (field.text || field.repeated) {
          expression = field.text
            ? `mixed<string | ${members.union}>(element, children, path, ${readers}, options)`
            : `choice<${members.union}>(children, path, ${readers}, options)`;
          if (members.mayBeAbsent) {
            expression = `present(${expression})`;
          }
          value = `filled(${variable})`;
        } else {
          expression = `oneOf<${members.union}>(children, path, ${readers}, ${last})`;
          if (!field.optional) {
            expression = requiredField(field, expression, "", context, openIn(field));
          }
        }
        break;
      }
    }
    (index === keeper ? kept : lines).push(`  const ${variable} = ${expression};`);
    if (isOpen(type, field) || takesAlong(field, context.openTypes)) {
      unknown.push(
        `  if (${variable} instanceof UnknownMemberError) {`,
        `    throw ${variable};`,
        "  }",
      );
    }
    if (!field.optional) {
      entries.push(`    ${key(field.property)}: ${variable},`);
    } else if (leavesOut) {
      entries.push(`    ${key(field.property)}: ${value},`);
    } else {
      entries.push(
        `    ...(${value} === undefined ? {} : { ${key(field.property)}: ${variable} }),`,
      );
    }
  });
  const any = type.fields.some((field) => field.kind === "any");
  const children = `childElements(element, ${scope}, options)`;
  const usesChildren = consumed.length > 0 || any;
  const preamble = [
    // First, since the attributes that are kept are in the scope of the children.
    ...kept,
    ...(scope === "scope" ? [] : [`  const keptScope = keeping(v${keeper}, scope);`]),
    ...(usesChildren ? [`  const children = ${children};`] : []),
    "  if (options.onReport !== undefined) {",
    `    reportUnread(element, ${usesChildren ? "children" : children}, path, scope, ${any ? '"any"' : namesOf(consumed, context)}, ${keeper === -1 ? namesOf(attributes, context) : '"any"'}, ${String(hasText || any)}, options);`,
    ...reportNilType(type, context),
    "  }",
  ];
  const object = leavesOut ? ["defined({", "  })"] : ["{", "  }"];
  const [open, close] = type.isClass
    ? [`new ${context.typeRef(type.name)}(${object[0]}`, `${object[1]})`]
    : object;
  const body = [
    ...preamble,
    ...lines,
    ...unknown,
    `  return ${open}`,
    ...entries,
    `${close};`,
  ].join("\n");
  return [
    `function read${type.name}(\n${parameters(body)}): ${context.typeRef(type.name)} {`,
    body,
    "}",
  ].join("\n");
}

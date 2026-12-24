/** Reads attribute declarations, attribute groups and wildcards into properties. */

import {
  type AnyAttribute,
  type AttributeDeclaration,
  type SimpleType,
  XML_NAMESPACE,
  formatAttributes,
  splitClarkName,
} from "@xmlez/xsd";
import { expressionOf } from "../simple.js";
import { documentationOf, propertyName } from "../text.js";
import type { Context, Prop, Typed } from "./decl.js";
import { addProp, attributeKey, sameAttribute } from "./props.js";
import { simpleInfoOfNode } from "./simple-info.js";
import { attributeXsd } from "./xsd-element-tags.js";
import { typeReference } from "./type-refs.js";
import type { GeneratorState } from "./state.js";

function attributeType(
  state: GeneratorState,
  type: string | undefined,
  simpleType: SimpleType | undefined,
  context: Context,
  name: string,
): Typed {
  if (simpleType !== undefined) {
    const label = `${context.label} > attribute "${name}"`;
    const info = simpleInfoOfNode(state, simpleType, { ...context, label });
    return { type: expressionOf(info), simple: { info, named: false } };
  }
  if (type === undefined) {
    return { type: "string", simple: { info: { category: "string" }, named: false } };
  }
  const reference = typeReference(state, type, context);
  return { type: reference.name, simple: reference.simple };
}

/** Adds attribute properties; returns the names of prohibited attributes. */
export function readAttributes(
  state: GeneratorState,
  declarations: readonly AttributeDeclaration[] | undefined,
  anyAttribute: AnyAttribute | undefined,
  context: Context,
  props: Prop[],
  seen: Set<string> = new Set(),
  outerGroup?: string,
): Set<string> {
  const prohibited = new Set<string>();
  for (const declaration of declarations ?? []) {
    if (declaration.kind === "attributeGroup") {
      const key =
        declaration.ref === undefined
          ? undefined
          : state.set.resolveQName(declaration.ref, context.document);
      const group = key === undefined ? undefined : state.set.attributeGroups.get(key);
      if (key === undefined || group === undefined) {
        state.warn(
          context,
          `attribute group "${declaration.ref ?? ""}" could not be resolved and is omitted`,
        );
        continue;
      }
      if (!seen.has(key)) {
        const inner = readAttributes(
          state,
          group.node.attributes,
          group.node.anyAttribute,
          { ...context, document: group.document },
          props,
          new Set([...seen, key]),
          outerGroup ?? key,
        );
        for (const name of inner) {
          prohibited.add(name);
        }
      }
      continue;
    }
    let local: string;
    let namespace: string | undefined;
    let typed: Typed = { type: "string" };
    let doc = documentationOf(declaration.annotation);
    // A reference without a value of its own takes the global attribute's.
    let values: { readonly default?: string; readonly fixed?: string } = declaration;
    if (declaration.ref !== undefined) {
      const key = state.set.resolveQName(declaration.ref, context.document);
      const global = key === undefined ? undefined : state.set.attributes.get(key);
      ({ namespace, local } = splitClarkName(key ?? declaration.ref));
      if (global !== undefined) {
        const globalContext = { ...context, document: global.document };
        const { type, simpleType } = global.node;
        typed = attributeType(state, type, simpleType, globalContext, local);
        doc ??= documentationOf(global.node.annotation);
        if (declaration.default === undefined && declaration.fixed === undefined) {
          values = global.node;
        }
      } else if (namespace !== XML_NAMESPACE) {
        state.warn(context, `attribute "${declaration.ref}" could not be resolved and is omitted`);
        continue;
      }
    } else {
      local = declaration.name ?? "";
      const form = declaration.form ?? context.document.schema.attributeFormDefault;
      namespace = form === "qualified" ? context.document.targetNamespace : undefined;
      typed = attributeType(state, declaration.type, declaration.simpleType, context, local);
    }
    // xml:* attributes keep their fixed prefix; others are matched by namespace.
    const xmlName = namespace === XML_NAMESPACE ? `xml:${local}` : local;
    const attributeNamespace = namespace === XML_NAMESPACE ? undefined : namespace;
    if (declaration.use === "prohibited") {
      prohibited.add(attributeKey(attributeNamespace, xmlName));
      continue;
    }
    if (attributeNamespace !== undefined) {
      state.prefixFor(attributeNamespace, context.document);
    }
    addProp(props, {
      name: propertyName(local),
      tag: "attribute",
      xmlName,
      namespace: attributeNamespace,
      type: typed.type,
      simple: typed.simple,
      defaultValue: values.default,
      fixedValue: values.fixed,
      optional: declaration.use !== "required",
      array: false,
      doc,
      xsd: attributeXsd(state, declaration, outerGroup, context),
    });
  }
  if (anyAttribute !== undefined && !props.some((prop) => prop.tag === "anyAttribute")) {
    addProp(props, {
      name: "otherAttributes",
      tag: "anyAttribute",
      type: "",
      optional: true,
      array: false,
      xsd: !state.roundTrip
        ? undefined
        : outerGroup !== undefined
          ? [`@xsdAttributeGroup ${state.qname(outerGroup, context.document)}`]
          : [
              `@xsdAttributes ${formatAttributes([
                ...(anyAttribute.namespace === undefined
                  ? []
                  : [["namespace", anyAttribute.namespace] as const]),
                ["processContents", anyAttribute.processContents ?? "strict"],
              ])}`,
            ],
    });
  }
  return prohibited;
}

/** All attributes of a named complex type, inherited ones included, without diagnostics. */
export function inheritedAttributes(state: GeneratorState, key: string, depth = 0): Prop[] {
  const component = state.set.types.get(key);
  if (component?.node.kind !== "complexType" || depth > 16) {
    return [];
  }
  const { node, document } = component;
  const context: Context = { document, label: "", owner: "", order: 0 };
  const props: Prop[] = [];
  const derivation = node.content?.derivation;
  state.quiet++;
  try {
    readAttributes(
      state,
      derivation?.attributes ?? node.attributes,
      derivation?.anyAttribute ?? node.anyAttribute,
      context,
      props,
    );
  } finally {
    state.quiet--;
  }
  const baseKey =
    derivation === undefined ? undefined : state.set.resolveQName(derivation.base, document);
  if (baseKey !== undefined) {
    for (const inherited of inheritedAttributes(state, baseKey, depth + 1)) {
      if (!props.some((prop) => sameAttribute(prop, inherited))) {
        props.push(inherited);
      }
    }
  }
  return props;
}

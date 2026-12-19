import type { Schema } from "../model.js";
import type { Xsd11Feature } from "../types.js";

/** Elements that exist only in XSD 1.1. */
const ELEMENTS: ReadonlySet<string> = new Set([
  "override",
  "defaultOpenContent",
  "openContent",
  "alternative",
  "assert",
  "assertion",
  "explicitTimezone",
]);

/** Attributes, by element, that exist only in XSD 1.1. */
const ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  schema: ["xpathDefaultNamespace", "defaultAttributes"],
  complexType: ["defaultAttributesApply"],
  element: ["targetNamespace"],
  attribute: ["targetNamespace", "inheritable"],
  any: ["notNamespace", "notQName"],
  anyAttribute: ["notNamespace", "notQName"],
  unique: ["ref"],
  key: ["ref"],
  keyref: ["ref"],
  selector: ["xpathDefaultNamespace"],
  field: ["xpathDefaultNamespace"],
};

type Component = Readonly<Record<string, unknown>> & { readonly kind: string };

function isComponent(value: unknown): value is Component {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "kind" in value &&
    typeof value.kind === "string"
  );
}

function visit(
  component: Component,
  path: string,
  parent: string | undefined,
  found: Xsd11Feature[],
): void {
  const { kind } = component;
  if (ELEMENTS.has(kind)) {
    found.push({ path, feature: `${kind} element` });
  }
  if (parent === "all" && (kind === "any" || kind === "group")) {
    found.push({ path, feature: `${kind} inside all` });
  }
  for (const attribute of ATTRIBUTES[kind] ?? []) {
    if (component[attribute] !== undefined) {
      found.push({ path: `${path}/@${attribute}`, feature: `${attribute} attribute` });
    }
  }
  const { substitutionGroup } = component;
  if (
    kind === "element" &&
    typeof substitutionGroup === "string" &&
    /\S\s+\S/.test(substitutionGroup)
  ) {
    found.push({ path: `${path}/@substitutionGroup`, feature: "several substitution group heads" });
  }
  for (const value of Object.values(component)) {
    if (Array.isArray(value)) {
      value.forEach((child: unknown, index) => {
        if (isComponent(child)) {
          visit(child, `${path}/${child.kind}[${index}]`, kind, found);
        }
      });
    } else if (isComponent(value)) {
      visit(value, `${path}/${value.kind}`, kind, found);
    }
  }
}

/**
 * Lists the XSD 1.1 constructs a schema uses, in document order. An empty
 * result means the schema is also valid XSD 1.0 as far as its vocabulary
 * goes. Paths use local names; array children carry their index in that
 * array.
 *
 * @example
 * ```ts
 * findXsd11Features(parseSchema(xml, adapter));
 * // [{ path: "/schema/element[0]/complexType/assert[0]", feature: "assert element" }]
 * ```
 */
export function findXsd11Features(schema: Schema): readonly Xsd11Feature[] {
  const found: Xsd11Feature[] = [];
  const root: unknown = schema;
  if (isComponent(root)) {
    visit(root, "/schema", undefined, found);
  }
  return found;
}

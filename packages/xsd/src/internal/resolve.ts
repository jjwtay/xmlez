import { parseSchema } from "../generated/schema.xml.js";
import type { Overridable, SchemaContent } from "../model.js";
import type {
  LoadSchemaSetOptions,
  SchemaComponent,
  SchemaDiagnostic,
  SchemaDocument,
  SchemaSet,
} from "../types.js";
import { XML_NAMESPACE, XSD_NAMESPACE } from "./namespace.js";

/**
 * Formats a qualified name in Clark notation: `{namespace}local`, or `local`
 * without a namespace. {@link SchemaSet} keys its components this way.
 *
 * @example
 * ```ts
 * clarkName("urn:lib", "Book"); // "{urn:lib}Book"
 * clarkName(undefined, "Book"); // "Book"
 * ```
 */
export function clarkName(namespace: string | undefined, local: string): string {
  return namespace === undefined || namespace === "" ? local : `{${namespace}}${local}`;
}

/**
 * Splits a Clark name into its namespace and local name; the reverse of
 * {@link clarkName}.
 *
 * @example
 * ```ts
 * splitClarkName("{urn:lib}Book"); // { namespace: "urn:lib", local: "Book" }
 * ```
 */
export function splitClarkName(name: string): {
  readonly namespace: string | undefined;
  readonly local: string;
} {
  const end = name.startsWith("{") ? name.indexOf("}") : -1;
  return end === -1
    ? { namespace: undefined, local: name }
    : { namespace: name.slice(1, end), local: name.slice(end + 1) };
}

/**
 * The WHATWG URL class, available in browsers and Node.js. Declared here so the
 * package needs neither the DOM nor Node.js typings.
 */
declare const URL: new (url: string, base: string) => { readonly href: string };

/** A URI scheme; two characters or more so that Windows drive letters are paths. */
const SCHEME = /^[a-z][a-z\d+.-]+:/i;

/** Resolves `location` against the location of the document that refers to it. */
function resolveLocation(location: string, base: string): string {
  if (SCHEME.test(location)) {
    return location;
  }
  if (SCHEME.test(base)) {
    return new URL(location, base).href;
  }
  if (location.startsWith("/")) {
    return location;
  }
  const parts = base.split("/").slice(0, -1);
  for (const part of location.split("/")) {
    if (part === "..") {
      const last = parts.at(-1);
      if (last === undefined || last === "..") {
        parts.push(part);
      } else if (last !== "") {
        parts.pop();
      }
    } else if (part !== "." && part !== "") {
      parts.push(part);
    }
  }
  return parts.join("/");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function namespacesOf(
  attributes: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const namespaces: Record<string, string> = {};
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (name === "xmlns") {
      namespaces[""] = value;
    } else if (name.startsWith("xmlns:")) {
      namespaces[name.slice("xmlns:".length)] = value;
    }
  }
  return namespaces;
}

/** Namespaces whose schemas are built in, so an import without a location is expected. */
const BUILT_IN_NAMESPACES: ReadonlySet<string> = new Set([XSD_NAMESPACE, XML_NAMESPACE]);

/**
 * Loads a schema and every schema it includes, imports, redefines or
 * overrides, and indexes their top-level components by Clark name.
 *
 * Problems with documents other than the entry are reported in
 * `diagnostics`, and loading continues. QNames are resolved with the
 * namespace declarations on each document's `<schema>` element.
 *
 * @param location - The entry document's location, passed to `options.load`.
 * @param options - The adapter that parses each document, and how to read one.
 * @returns The documents and their components.
 * @throws When the entry document cannot be loaded or parsed.
 * @example
 * ```ts
 * import { readFile } from "node:fs/promises";
 * import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
 * import { loadSchemaSet } from "@xmlez/xsd";
 *
 * const set = await loadSchemaSet("schemas/order.xsd", {
 *   adapter: fastXmlParserAdapter,
 *   load: (location) => readFile(location, "utf8"),
 * });
 * set.types.get("{urn:example:order}Address");
 * ```
 */
export async function loadSchemaSet(
  location: string,
  options: LoadSchemaSetOptions,
): Promise<SchemaSet> {
  const documents: SchemaDocument[] = [];
  const diagnostics: SchemaDiagnostic[] = [];
  const chameleons = new WeakSet<SchemaDocument>();
  /** The documents by location; `undefined` for one that cannot be loaded. */
  const loaded = new Map<string, SchemaDocument | undefined>();
  /** What each document includes, redefines or overrides. */
  const included = new Map<SchemaDocument, SchemaDocument[]>();
  const elements = new Map<string, SchemaComponent<Extract<SchemaContent, { kind: "element" }>>>();
  const types = new Map<
    string,
    SchemaComponent<Extract<SchemaContent, { kind: "simpleType" | "complexType" }>>
  >();
  const groups = new Map<string, SchemaComponent<Extract<SchemaContent, { kind: "group" }>>>();
  const attributeGroups = new Map<
    string,
    SchemaComponent<Extract<SchemaContent, { kind: "attributeGroup" }>>
  >();
  const attributes = new Map<
    string,
    SchemaComponent<Extract<SchemaContent, { kind: "attribute" }>>
  >();

  /** The reading that first declared each component of each file: one file can be read twice. */
  const readings = new Map<string, SchemaDocument>();

  const warn = (document: SchemaDocument, message: string): void => {
    diagnostics.push({ severity: "warning", location: document.location, message });
  };

  const resolveQName = (qname: string, document: SchemaDocument): string | undefined => {
    const colon = qname.indexOf(":");
    const local = qname.slice(colon + 1);
    if (colon === -1) {
      const namespace = document.namespaces[""];
      return clarkName(
        namespace === undefined && chameleons.has(document) ? document.targetNamespace : namespace,
        local,
      );
    }
    const prefix = qname.slice(0, colon);
    if (prefix === "xml") {
      return clarkName(XML_NAMESPACE, local);
    }
    // Not what every object inherits, such as `toString`.
    const namespace = Object.hasOwn(document.namespaces, prefix)
      ? document.namespaces[prefix]
      : undefined;
    return namespace === undefined ? undefined : clarkName(namespace, local);
  };

  /** The locations of a document and of those that it includes, redefines or overrides, directly or not. */
  const withIncluded = (document: SchemaDocument | undefined): ReadonlySet<string> => {
    const found = new Set<SchemaDocument>(document === undefined ? [] : [document]);
    for (const next of found) {
      for (const inner of included.get(next) ?? []) {
        found.add(inner);
      }
    }
    return new Set([...found].map((next) => next.location));
  };

  const register = (
    item: SchemaContent | Overridable,
    document: SchemaDocument,
    replace: boolean,
    /** For a redefinition: the schema that it redefines, and the locations of its documents. */
    redefined?: { readonly location: string; readonly locations: ReadonlySet<string> },
  ): void => {
    if (!("name" in item) || item.name === undefined) {
      return;
    }
    const key = clarkName(document.targetNamespace, item.name);
    const add = <T>(map: Map<string, SchemaComponent<T>>, node: T, label: string): void => {
      const id = `${label}\n${key}\n${document.location}`;
      const reading = readings.get(id) ?? document;
      readings.set(id, reading);
      if (reading !== document) {
        return;
      }
      if (map.has(key) && !replace) {
        warn(document, `Duplicate ${label} "${key}"`);
        return;
      }
      if (redefined === undefined) {
        map.set(key, { key, node, document });
        return;
      }
      const previous = map.get(key);
      let original = previous;
      while (original !== undefined && !redefined.locations.has(original.document.location)) {
        original = original.redefines;
      }
      if (original === undefined) {
        warn(document, `Redefined ${label} "${key}" is not in "${redefined.location}"`);
      } else if (previous !== undefined && previous !== original) {
        warn(
          document,
          `The ${label} "${key}" is redefined here and in "${previous.document.location}", which do not build on each other: only the one here is used`,
        );
      }
      map.set(key, {
        key,
        node,
        document,
        ...(original === undefined ? {} : { redefines: original }),
      });
    };
    switch (item.kind) {
      case "element":
        add(elements, item, "element");
        break;
      case "simpleType":
      case "complexType":
        add(types, item, "type");
        break;
      case "group":
        add(groups, item, "group");
        break;
      case "attributeGroup":
        add(attributeGroups, item, "attribute group");
        break;
      case "attribute":
        add(attributes, item, "attribute");
        break;
      case "notation":
        break;
    }
  };

  const include = (document: SchemaDocument, other: SchemaDocument | undefined): void => {
    if (other !== undefined) {
      included.set(document, [...(included.get(document) ?? []), other]);
    }
  };

  const visit = async (
    resolved: string,
    from: SchemaDocument | undefined,
    chameleonNamespace: string | undefined,
  ): Promise<SchemaDocument | undefined> => {
    const id = `${resolved}\n${chameleonNamespace ?? ""}`;
    if (loaded.has(id)) {
      return loaded.get(id);
    }
    loaded.set(id, undefined);
    let document: SchemaDocument;
    try {
      const schema = parseSchema(await options.load(resolved), options.adapter);
      document = {
        location: resolved,
        schema,
        targetNamespace: schema.targetNamespace ?? chameleonNamespace,
        namespaces: namespacesOf(schema.otherAttributes),
      };
    } catch (error) {
      const message = `Could not load "${resolved}": ${messageOf(error)}`;
      if (from === undefined) {
        throw new Error(message, { cause: error });
      }
      warn(from, message);
      return undefined;
    }
    loaded.set(id, document);
    if (document.schema.targetNamespace === undefined && chameleonNamespace !== undefined) {
      chameleons.add(document);
    }
    documents.push(document);
    for (const item of document.schema.content) {
      switch (item.kind) {
        case "include":
          include(
            document,
            await visit(
              resolveLocation(item.schemaLocation, resolved),
              document,
              document.targetNamespace,
            ),
          );
          break;
        case "import":
          if (item.schemaLocation !== undefined) {
            await visit(resolveLocation(item.schemaLocation, resolved), document, undefined);
          } else if (item.namespace === undefined || !BUILT_IN_NAMESPACES.has(item.namespace)) {
            warn(document, `Import of "${item.namespace ?? "no namespace"}" has no schemaLocation`);
          }
          break;
        case "redefine":
        case "override": {
          const base = resolveLocation(item.schemaLocation, resolved);
          const other = await visit(base, document, document.targetNamespace);
          include(document, other);
          const redefined =
            item.kind === "redefine"
              ? { location: base, locations: withIncluded(other) }
              : undefined;
          for (const replacement of item.content) {
            register(replacement, document, true, redefined);
          }
          break;
        }
        default:
          register(item, document, false);
      }
    }
    return document;
  };

  await visit(location, undefined, undefined);

  const substitutionGroups = new Map<string, string[]>();
  for (const { key, node, document } of elements.values()) {
    for (const qname of node.substitutionGroup?.split(/\s+/).filter(Boolean) ?? []) {
      const head = resolveQName(qname, document);
      if (head === undefined) {
        warn(document, `Unknown prefix in QName "${qname}"`);
        continue;
      }
      const members = substitutionGroups.get(head) ?? [];
      members.push(key);
      substitutionGroups.set(head, members);
    }
  }
  // Members of a member are members too.
  const transitive = new Map<string, readonly string[]>();
  for (const head of substitutionGroups.keys()) {
    const all: string[] = [];
    const pending = [...(substitutionGroups.get(head) ?? [])];
    for (let member = pending.shift(); member !== undefined; member = pending.shift()) {
      if (!all.includes(member) && member !== head) {
        all.push(member);
        pending.push(...(substitutionGroups.get(member) ?? []));
      }
    }
    const order = [...elements.keys()];
    transitive.set(
      head,
      all.toSorted((a, b) => order.indexOf(a) - order.indexOf(b)),
    );
  }

  return {
    documents,
    elements,
    types,
    groups,
    attributeGroups,
    attributes,
    substitutionGroups: transitive,
    diagnostics,
    resolveQName,
  };
}

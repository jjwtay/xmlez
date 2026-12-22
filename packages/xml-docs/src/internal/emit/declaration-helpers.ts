/** The runtime helpers that give every name of a built document its namespace. */

import type { Helper } from "./context.js";

/**
 * A module with namespaces has a constant `NAMESPACES`, the prefixes of its
 * types. Its writers mark what does not follow from a name alone, since `a:k`
 * from a document and `a:x` from a type can mean different namespaces:
 * `{kept}` is before the name of a kept attribute, `{raw}` before that of a raw
 * element and `{type}` before that of an `xsi:type` whose value is a type's
 * name. They are never in a value, which can have any text: no XML name
 * contains a brace. `settle` removes the marks.
 */
export const DECLARATION_HELPERS: readonly Helper[] = [
  {
    name: "prefixOf",
    code: `function prefixOf(name: string): string {
  const colon = name.indexOf(":");
  return colon === -1 ? "" : name.slice(0, colon);
}`,
  },
  {
    // A kept attribute can use a prefix that is declared further up. It gets
    // that declaration, unless an ancestor keeps it or the builder makes it.
    name: "withDeclarations",
    code: `function withDeclarations(
  attributes: Readonly<Record<string, string>>,
  scope: Scope,
): Record<string, string> {
  const missing: Record<string, string> = {};
  for (const name of Object.keys(attributes)) {
    const prefix = prefixOf(name);
    const uri = ownValue(scope, prefix);
    if (
      prefix !== "" &&
      prefix !== "xml" &&
      prefix !== "xmlns" &&
      uri !== undefined &&
      attributes["xmlns:" + prefix] === undefined &&
      uri !== (ownValue(scope, "kept:" + prefix) ?? ownValue(NAMESPACES, prefix))
    ) {
      missing["xmlns:" + prefix] = uri;
    }
  }
  return { ...missing, ...attributes };
}`,
  },
  {
    // The scope for the children of an element that keeps its attributes. The
    // declarations it keeps are entered as "kept:prefix", which is no prefix.
    name: "keeping",
    code: `function keeping(attributes: Readonly<Record<string, string>>, scope: Scope): Scope {
  const kept: Record<string, string> = {};
  for (const [name, uri] of Object.entries(attributes)) {
    if (name.startsWith("xmlns:")) {
      kept["kept:" + name.slice(6)] = uri;
    }
  }
  return { ...scope, ...kept };
}`,
  },
  {
    name: "keptAttributes",
    code: `function keptAttributes(attributes: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => ["{kept}" + name, value]),
  );
}`,
  },
  {
    name: "rawNodes",
    code: `function rawNodes(nodes: readonly XmlNode[]): XmlNode[] {
  return nodes.map((node) =>
    isXmlText(node)
      ? node
      : createElement("{raw}" + getTagName(node), getAttributes(node), getChildren(node)),
  );
}`,
  },
  {
    // Whether a prefix can be written for one of the builder's names, in an
    // element without what is below it.
    name: "writesPrefix",
    code: `function writesPrefix(element: XmlElement, prefix: string, names: Names): boolean {
  const written = (name: string, isElement: boolean): boolean => {
    const tag = prefixOf(name);
    const chosen = ownValue(names.written, tag) ?? tag;
    return prefix === (chosen === "" && !isElement ? tag : chosen);
  };
  const attributes = Object.entries(getAttributes(element));
  return (
    written(getTagName(element), !attributes.some(([name, value]) => namesBareType(name, value))) ||
    attributes.some(
      ([name, value]) =>
        written(typeAttribute(name) ?? name, false) ||
        (typeAttribute(name) !== undefined && written(value, false)),
    )
  );
}`,
  },
  {
    // The name of an attribute marked as having a type's name, without the mark.
    name: "typeAttribute",
    code: `function typeAttribute(name: string): string | undefined {
  return name.startsWith("{type}") ? name.slice(6) : undefined;
}`,
  },
  {
    // Whether an attribute's value is a type in no namespace. Its element has
    // to have a prefix, unless it is in no namespace too.
    name: "namesBareType",
    code: `function namesBareType(name: string, value: string): boolean {
  return typeAttribute(name) !== undefined && !value.includes(":");
}`,
  },
  {
    // Whether a prefix is used by the names of kept attributes, or else by the
    // builder's own names, in an element and below it.
    name: "usesPrefix",
    code: `function usesPrefix(
  element: XmlElement,
  prefix: string,
  kept: boolean,
  names: Names,
): boolean {
  const used = kept
    ? Object.keys(getAttributes(element)).some((name) => name.startsWith("{kept}" + prefix + ":"))
    : writesPrefix(element, prefix, names);
  return (
    used ||
    getChildren(element).some((child) => {
      if (isXmlText(child) || getTagName(child).startsWith("{raw}")) {
        return false;
      }
      // Another declaration ends this one. For the builder's names, only one
      // that they can use does.
      const uri = getAttributes(child)["{kept}xmlns:" + prefix];
      return uri === undefined || (!kept && uri !== ownValue(names.declared, prefix))
        ? usesPrefix(child, prefix, kept, names)
        : false;
    })
  );
}`,
  },
  {
    name: "Outer",
    code: `/** What an element being written is inside of. */
interface Outer {
  readonly names: Names;
  /** The declarations in scope. */
  readonly scope: Scope;
  /** The ones that kept attributes and raw content mean: those written without an option. */
  readonly meant: Scope;
  /** Whether the element is in one that has a namespace. */
  readonly inNamespace: boolean;
}`,
  },
  {
    name: "Place",
    code: `/** An element being written: the declarations in scope, those added to it, and what it keeps. */
interface Place {
  readonly names: Names;
  scope: Scope;
  readonly added: Record<string, string>;
  readonly kept: Record<string, string>;
}`,
  },
  {
    name: "declareAt",
    code: `function declareAt(place: Place, prefix: string, uri: string): void {
  const name = prefix === "" ? "xmlns" : "xmlns:" + prefix;
  delete place.kept[name];
  place.added[name] = uri;
  place.scope = { ...place.scope, [prefix]: uri };
}`,
  },
  {
    // One of the builder's names, with another prefix where its own means
    // something else: one that has the namespace already, or else a new one.
    // Only an element can do without a prefix wherever it is.
    name: "nameAt",
    code: `function nameAt(place: Place, name: string, isElement: boolean): string {
  const tag = prefixOf(name);
  const uri = ownValue(NAMESPACES, tag);
  if (uri === undefined) {
    return name;
  }
  const local = name.slice(tag.length + 1);
  const chosen = ownValue(place.names.written, tag) ?? tag;
  if (chosen === "" && isElement) {
    if (place.scope[""] !== uri) {
      declareAt(place, "", uri);
    }
    return local;
  }
  const prefix = chosen === "" ? tag : chosen;
  if (ownValue(place.scope, prefix) === uri) {
    return prefix + ":" + local;
  }
  let other = Object.keys(place.scope).find(
    (candidate) => candidate !== "" && ownValue(place.scope, candidate) === uri,
  );
  if (other === undefined) {
    let count = 1;
    while (prefix + count in place.scope || prefix + count in NAMESPACES) {
      count++;
    }
    other = prefix + count;
    declareAt(place, other, uri);
  }
  return other + ":" + local;
}`,
  },
  {
    // The attributes an element keeps. A declaration that is in the way of a
    // prefix of the builder is left out if no kept attribute relies on it. None
    // relies on a default one.
    name: "keptAt",
    code: `function keptAt(element: XmlElement, names: Names): Record<string, string> {
  const inTheWay = (name: string, value: string): boolean => {
    if (name === "xmlns") {
      const uri = names.declared[""];
      return uri !== undefined && uri !== value;
    }
    const prefix = name.startsWith("xmlns:") ? name.slice(6) : "";
    const uri = prefix === "" ? undefined : ownValue(names.declared, prefix);
    return (
      uri !== undefined &&
      uri !== value &&
      usesPrefix(element, prefix, false, names) &&
      !usesPrefix(element, prefix, true, names)
    );
  };
  return Object.fromEntries(
    Object.entries(getAttributes(element)).flatMap(([marked, value]) => {
      const name = marked.slice(6);
      return marked.startsWith("{kept}") && !inTheWay(name, value) ? [[name, value]] : [];
    }),
  );
}`,
  },
  {
    // Writes the type's name in xsi:type. The document's own xsi:type is kept
    // too, maybe with other prefixes: it stays if it names the same type.
    name: "typeAt",
    code: `function typeAt(place: Place, attribute: string, type: string): readonly [string, string] {
  const { kept } = place;
  const tag = prefixOf(type);
  const uri = ownValue(NAMESPACES, tag) ?? "";
  const local = type.slice(type.indexOf(":") + 1);
  const same = Object.keys(kept).find(
    (name) =>
      name.endsWith(":type") && ownValue(place.scope, prefixOf(name)) === ownValue(NAMESPACES, prefixOf(attribute)),
  );
  if (same !== undefined) {
    const value = (kept[same] ?? "").trim();
    const prefix = prefixOf(value);
    delete kept[same];
    if (
      (ownValue(place.scope, prefix) ?? (prefix === "" ? "" : undefined)) === uri &&
      value.slice(value.indexOf(":") + 1) === local
    ) {
      return [same, value];
    }
  }
  if (uri === "" && (place.scope[""] ?? "") !== "") {
    declareAt(place, "", "");
  }
  const unprefixed = ownValue(place.names.written, tag) === "" && place.scope[""] === uri;
  return [nameAt(place, attribute, false), unprefixed ? local : nameAt(place, type, false)];
}`,
  },
  {
    // The scope as a document without the option has it, for what is below an
    // element: for the names in kept attributes and raw content.
    name: "meantBelow",
    code: `function meantBelow(element: XmlElement, outer: Outer): Scope {
  const attributes = getAttributes(element);
  const declarations = Object.fromEntries(
    Object.entries(attributes).flatMap(([name, value]) =>
      name === "{kept}xmlns" || name.startsWith("{kept}xmlns:") ? [[name.slice(6), value]] : [],
    ),
  );
  const meant = scopeOf(createElement("scope", declarations, []), outer.meant);
  const isBare =
    Object.entries(attributes).some(([name, value]) => namesBareType(name, value)) ||
    (outer.inNamespace &&
      !getTagName(element).includes(":") &&
      declarations["xmlns"] === undefined);
  return isBare ? { ...meant, "": "" } : meant;
}`,
  },
  {
    // Raw content, with the declarations that it relied on and that the option
    // changed. One is its being in no namespace.
    name: "rawAt",
    code: `function rawAt(element: XmlElement, outer: Outer): XmlElement {
  const raw = createElement(
    getTagName(element).slice(5),
    getAttributes(element),
    getChildren(element),
  );
  if (!outer.names.changed) {
    return raw;
  }
  const free = new Set<string>();
  freePrefixes(raw, new Set(["xml"]), free);
  const declarations: Record<string, string> = {};
  for (const prefix of free) {
    const uri = ownValue(outer.meant, prefix) ?? (prefix === "" ? "" : undefined);
    if (uri !== undefined && uri !== (ownValue(outer.scope, prefix) ?? "")) {
      declarations[prefix === "" ? "xmlns" : "xmlns:" + prefix] = uri;
    }
  }
  return createElement(
    getTagName(raw),
    { ...declarations, ...getAttributes(raw) },
    getChildren(raw),
  );
}`,
  },
  {
    // Removes the marks, and gives every name the namespace it is meant to
    // have. An element without a prefix is in no namespace; one that is not
    // inside a namespaced element is left as it is, since such names are
    // matched as written, whatever the default namespace of the document is.
    // Most elements have no attributes, so nothing to settle but their name:
    // they take a short path if its prefix means the right namespace already.
    name: "settle",
    code: `function settle(element: XmlElement, outer: Outer): XmlElement {
  const tag = getTagName(element);
  if (tag.startsWith("{raw}")) {
    return rawAt(element, outer);
  }
  const { names } = outer;
  const own = prefixOf(tag);
  const uri = ownValue(NAMESPACES, own);
  const chosen = ownValue(names.written, own) ?? own;
  if (!(":@" in element) && uri !== undefined && ownValue(outer.scope, chosen) === uri) {
    const local = tag.slice(own.length + 1);
    const within = outer.inNamespace ? outer : { ...outer, inNamespace: true };
    return createElement(
      chosen === "" ? local : chosen + ":" + local,
      {},
      getChildren(element).map((child) => (isXmlText(child) ? child : settle(child, within))),
    );
  }
  const attributes = Object.entries(getAttributes(element));
  const meant = meantBelow(element, outer);
  const kept = keptAt(element, names);
  const place: Place = {
    names,
    scope: scopeOf(createElement(tag, kept, []), outer.scope),
    added: {},
    kept,
  };
  for (const prefix of names.changed ? Object.keys(kept).map(prefixOf) : []) {
    const before = prefix === "xmlns" ? undefined : ownValue(meant, prefix);
    if (prefix !== "" && before !== undefined && before !== ownValue(place.scope, prefix)) {
      declareAt(place, prefix, before);
    }
  }
  const isBareType = attributes.some(([name, value]) => namesBareType(name, value));
  const name = nameAt(place, tag, !isBareType);
  if (!tag.includes(":") && (place.scope[""] ?? "") !== (meant[""] ?? "")) {
    declareAt(place, "", meant[""] ?? "");
  }
  const written = Object.fromEntries(
    attributes
      .filter(([attribute]) => !attribute.startsWith("{kept}"))
      .map(([attribute, value]) => {
        const name = typeAttribute(attribute);
        return name === undefined
          ? [nameAt(place, attribute, false), value]
          : typeAt(place, name, value);
      }),
  );
  const below: Outer = { names, scope: place.scope, meant, inNamespace: uri !== undefined };
  const children = getChildren(element).map((child) =>
    isXmlText(child) ? child : settle(child, below),
  );
  return createElement(name, { ...written, ...place.added, ...kept }, children);
}`,
  },
];

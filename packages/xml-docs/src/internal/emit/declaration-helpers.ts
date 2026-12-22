/** The runtime helpers for namespace declarations that `@xmlAnyAttribute` properties keep. */

import type { Helper } from "./context.js";

/**
 * A module that keeps attributes has a constant `NAMESPACES`, the prefixes its
 * builders declare. When it is not empty, its writers mark what they did not
 * name themselves, since `a:k` from a document and `a:x` from a type can mean
 * different namespaces: `{kept}` is before the name of a kept attribute,
 * `{raw}` before that of a raw element and `{type}` before a type's name in
 * `xsi:type`. No XML name contains a brace. `settle` removes the marks.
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
    const uri = scope[prefix];
    if (
      prefix !== "" &&
      prefix !== "xml" &&
      prefix !== "xmlns" &&
      uri !== undefined &&
      attributes["xmlns:" + prefix] === undefined &&
      uri !== (scope["kept:" + prefix] ?? NAMESPACES[prefix])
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
    // Whether a prefix is used by the names of kept attributes, or else by the
    // builder's own names, in an element and below it.
    name: "usesPrefix",
    code: `function usesPrefix(element: XmlElement, prefix: string, kept: boolean): boolean {
  const attributes = Object.entries(getAttributes(element));
  const used = kept
    ? attributes.some(([name]) => name.startsWith("{kept}" + prefix + ":"))
    : prefixOf(getTagName(element)) === prefix ||
      attributes.some(
        ([name, value]) =>
          prefixOf(name) === prefix ||
          (value.startsWith("{type}") && prefixOf(value.slice(6)) === prefix),
      );
  return (
    used ||
    getChildren(element).some((child) => {
      if (isXmlText(child) || getTagName(child).startsWith("{raw}")) {
        return false;
      }
      // Another declaration ends this one. For the builder's names, only one
      // that they can use does.
      const uri = getAttributes(child)["{kept}xmlns:" + prefix];
      return uri === undefined || (!kept && uri !== NAMESPACES[prefix])
        ? usesPrefix(child, prefix, kept)
        : false;
    })
  );
}`,
  },
  {
    name: "Place",
    code: `/** An element being written: the declarations in scope, and those added to it. */
interface Place {
  scope: Scope;
  readonly added: Record<string, string>;
}`,
  },
  {
    name: "declareAt",
    code: `function declareAt(place: Place, prefix: string, uri: string): void {
  place.added[prefix === "" ? "xmlns" : "xmlns:" + prefix] = uri;
  place.scope = { ...place.scope, [prefix]: uri };
}`,
  },
  {
    // One of the builder's names, with another prefix where its own means
    // something else: one that has the namespace already, or else a new one.
    name: "nameAt",
    code: `function nameAt(place: Place, name: string): string {
  const prefix = prefixOf(name);
  const uri = NAMESPACES[prefix];
  if (uri === undefined || place.scope[prefix] === uri) {
    return name;
  }
  let other = Object.keys(place.scope).find(
    (candidate) => candidate !== "" && place.scope[candidate] === uri,
  );
  if (other === undefined) {
    let count = 1;
    while (prefix + count in place.scope || prefix + count in NAMESPACES) {
      count++;
    }
    other = prefix + count;
    declareAt(place, other, uri);
  }
  return other + name.slice(prefix.length);
}`,
  },
  {
    // The attributes an element keeps. A declaration that is in the way of a
    // prefix of the builder is left out if no kept attribute relies on it.
    name: "keptAt",
    code: `function keptAt(element: XmlElement): Record<string, string> {
  return Object.fromEntries(
    Object.entries(getAttributes(element)).flatMap(([marked, value]) => {
      const name = marked.slice(6);
      const prefix = name.startsWith("xmlns:") ? name.slice(6) : "";
      const uri = NAMESPACES[prefix];
      const replaced =
        uri !== undefined &&
        uri !== value &&
        usesPrefix(element, prefix, false) &&
        !usesPrefix(element, prefix, true);
      return marked.startsWith("{kept}") && !replaced ? [[name, value]] : [];
    }),
  );
}`,
  },
  {
    // Writes the type's name in xsi:type. The document's own xsi:type is kept
    // too, maybe with other prefixes: it stays if it names the same type.
    name: "typeAt",
    code: `function typeAt(
  place: Place,
  attribute: string,
  type: string,
  kept: Record<string, string>,
): readonly [string, string] {
  const uri = NAMESPACES[prefixOf(type)] ?? "";
  const same = Object.keys(kept).find(
    (name) =>
      name.endsWith(":type") && place.scope[prefixOf(name)] === NAMESPACES[prefixOf(attribute)],
  );
  if (same !== undefined) {
    const value = (kept[same] ?? "").trim();
    const prefix = prefixOf(value);
    delete kept[same];
    if (
      (place.scope[prefix] ?? (prefix === "" ? "" : undefined)) === uri &&
      value.slice(value.indexOf(":") + 1) === type.slice(type.indexOf(":") + 1)
    ) {
      return [same, value];
    }
  }
  if (uri === "" && (place.scope[""] ?? "") !== "") {
    delete kept["xmlns"];
    declareAt(place, "", "");
  }
  return [nameAt(place, attribute), nameAt(place, type)];
}`,
  },
  {
    // Removes the marks, and gives every name the namespace it is meant to
    // have. An element without a prefix is in no namespace; one that is not
    // inside a namespaced element is left as it is, since such names are
    // matched as written, whatever the default namespace of the document is.
    name: "settle",
    code: `function settle(element: XmlElement, outer: Scope, inNamespace: boolean): XmlElement {
  const tag = getTagName(element);
  if (tag.startsWith("{raw}")) {
    return createElement(tag.slice(5), getAttributes(element), getChildren(element));
  }
  const kept = keptAt(element);
  const place: Place = { scope: scopeOf(createElement(tag, kept, []), outer), added: {} };
  const name = nameAt(place, tag);
  const namespaced = NAMESPACES[prefixOf(tag)] !== undefined;
  if (inNamespace && !tag.includes(":") && kept["xmlns"] === undefined && (place.scope[""] ?? "") !== "") {
    declareAt(place, "", "");
  }
  const attributes = Object.fromEntries(
    Object.entries(getAttributes(element))
      .filter(([attribute]) => !attribute.startsWith("{kept}"))
      .map(([attribute, value]) =>
        value.startsWith("{type}")
          ? typeAt(place, attribute, value.slice(6), kept)
          : [nameAt(place, attribute), value],
      ),
  );
  const children = getChildren(element).map((child) =>
    isXmlText(child) ? child : settle(child, place.scope, namespaced),
  );
  return createElement(name, { ...attributes, ...place.added, ...kept }, children);
}`,
  },
];

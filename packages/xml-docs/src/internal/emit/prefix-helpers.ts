/** The runtime helpers for the prefixes a document is written with: the `prefixes` write option. */

import type { Helper } from "./context.js";

/**
 * Writers name elements with the prefixes of the `@xmlNamespace` tags, which
 * the constant `NAMESPACES` of a module has with their URIs. `namesOf` turns
 * the option into what is written instead, and `settle` renames.
 */
export const PREFIX_HELPERS: readonly Helper[] = [
  {
    name: "Names",
    code: `/** The prefixes a document is written with. */
interface Names {
  /** Whether an option changes them. */
  readonly changed: boolean;
  /** The prefix that is written for each prefix of the types. */
  readonly written: Scope;
  /** The namespaces the root declares, by prefix. */
  readonly declared: Scope;
}`,
  },
  {
    name: "XSI",
    code: `const XSI = "http://www.w3.org/2001/XMLSchema-instance";`,
  },
  {
    name: "NC_NAME",
    code: `const NC_NAME =
  /^[A-Z_a-z\\xC0-\\xD6\\xD8-\\xF6\\xF8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}][-.0-9A-Z_a-z\\xB7\\xC0-\\xD6\\xD8-\\xF6\\xF8-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u203F\\u2040\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}]*$/u;`,
  },
  {
    // A fault in the options is the caller's, as it is in checkOptions.
    name: "failPrefix",
    code: `function failPrefix(message: string): never {
  throw new TypeError("Invalid write options: prefixes " + message);
}`,
  },
  {
    name: "chosenPrefixes",
    code: `function chosenPrefixes(options: XmlWriteOptions): ReadonlyMap<string, string> {
  const known = new Set(Object.values(NAMESPACES));
  const chosen = new Map<string, string>();
  for (const [uri, prefix] of Object.entries(options.prefixes ?? {})) {
    if (uri === XSI && prefix !== "xsi") {
      failPrefix('has "' + prefix + '" for "' + uri + '", whose prefix is always "xsi"');
    }
    if (uri === XSI || !known.has(uri)) {
      continue;
    }
    if (prefix !== "" && (!NC_NAME.test(prefix) || prefix === "xml" || prefix === "xmlns")) {
      failPrefix('has "' + prefix + '" for "' + uri + '", which cannot be a prefix');
    }
    chosen.set(uri, prefix);
  }
  return chosen;
}`,
  },
  {
    // An empty prefix keeps the prefixes of the types beside it: names that the
    // default namespace does not cover need one. With another prefix they are
    // kept for text that contains them, where nothing else has them.
    name: "namesOf",
    code: `function namesOf(options: XmlWriteOptions): Names {
  const chosen = chosenPrefixes(options);
  if (chosen.size === 0) {
    return { changed: false, written: {}, declared: NAMESPACES };
  }
  const taken = new Map([["xsi", XSI]]);
  const take = (prefix: string, uri: string): void => {
    const other = taken.get(prefix);
    if (other !== undefined && other !== uri) {
      failPrefix('gives "' + other + '" and "' + uri + '" the same prefix, "' + prefix + '"');
    }
    taken.set(prefix, uri);
  };
  const tags = Object.entries(NAMESPACES);
  for (const [tag, uri] of tags) {
    const prefix = chosen.get(uri) ?? tag;
    take(prefix, uri);
    if (prefix === "") {
      take(tag, uri);
    }
  }
  return {
    changed: true,
    written: Object.fromEntries(tags.map(([tag, uri]) => [tag, chosen.get(uri) ?? tag])),
    declared: Object.fromEntries(
      tags.flatMap(([tag, uri]) => [
        [chosen.get(uri) ?? tag, uri],
        ...((taken.get(tag) ?? uri) === uri ? [[tag, uri]] : []),
      ]),
    ),
  };
}`,
  },
  {
    name: "declareNamespaces",
    code: `function declareNamespaces(element: XmlElement, scope: Scope): XmlElement {
  const declarations = Object.fromEntries(
    Object.entries(scope).map(([prefix, uri]) => [prefix === "" ? "xmlns" : "xmlns:" + prefix, uri]),
  );
  return createElement(
    getTagName(element),
    { ...declarations, ...getAttributes(element) },
    getChildren(element),
  );
}`,
  },
  {
    // The root of a document whose writers left marks. A root in no namespace
    // does not declare a default one.
    name: "settledRoot",
    code: `function settledRoot(element: XmlElement, names: Names): XmlElement {
  const { "": unprefixed, ...prefixed } = names.declared;
  const scope =
    unprefixed === undefined || !getTagName(element).includes(":")
      ? prefixed
      : { "": unprefixed, ...prefixed };
  return settle(declareNamespaces(element, scope), {
    names,
    scope,
    meant: NAMESPACES,
    inNamespace: false,
  });
}`,
  },
  {
    // The same for a module whose writers leave none: without the option there
    // is nothing to settle.
    name: "namedRoot",
    code: `function namedRoot(element: XmlElement, names: Names): XmlElement {
  return names.changed ? settledRoot(element, names) : declareNamespaces(element, names.declared);
}`,
  },
];

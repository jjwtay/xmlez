/** Finds the namespaces of a DTD: it only knows prefixes. */

import type { DtdToXsdOptions } from "../../types.js";
import type { Dtd } from "../dtd.js";
import { fail, type TextPosition } from "../read/text.js";

export const XSD_NAMESPACE = "http://www.w3.org/2001/XMLSchema";
export const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";

export interface Namespaces {
  /** The namespace of names without a prefix, and of the first document; `""` for none. */
  readonly target: string;
  /** The namespaces by the prefixes of the DTD. */
  readonly byPrefix: ReadonlyMap<string, string>;
  /** The first prefix of each namespace, for the names of files. */
  readonly fileNames: ReadonlyMap<string, string>;
  /** The defaults of `xmlns` in the DTD. */
  readonly defaults: readonly string[];
}

export interface ExpandedName {
  readonly namespace: string;
  readonly local: string;
}

/** Whether an attribute declares a namespace, and is no attribute of a schema. */
export function declaresNamespace(attribute: string): boolean {
  return attribute === "xmlns" || attribute.startsWith("xmlns:");
}

const prefixOf = (name: string): string => name.slice(0, Math.max(0, name.indexOf(":")));

export function findNamespaces(
  { elements, attributes }: Dtd,
  options: Pick<DtdToXsdOptions, "namespace" | "namespaces">,
): Namespaces {
  const byPrefix = new Map([["xml", XML_NAMESPACE]]);
  const defaults = new Set<string>();
  for (const { name, value } of [...attributes.values()].flatMap((list) => [...list.values()])) {
    if (name === "xmlns" && value) {
      defaults.add(value);
    } else if (name.startsWith("xmlns:") && value && !byPrefix.has(name.slice(6))) {
      byPrefix.set(name.slice(6), value);
    }
  }
  for (const [prefix, namespace] of Object.entries(options.namespaces ?? {})) {
    byPrefix.set(prefix, namespace);
  }
  const prefixes = [...elements.keys()].map(prefixOf);
  const [first = ""] = prefixes;
  const ofFirst = prefixes.includes("") ? undefined : byPrefix.get(first);
  const [firstDefault = ""] = defaults;
  return {
    target: options.namespace ?? ofFirst ?? firstDefault,
    byPrefix,
    fileNames: new Map([...byPrefix].toReversed().map(([prefix, uri]) => [uri, prefix])),
    defaults: options.namespace === undefined && ofFirst === undefined ? [...defaults] : [],
  };
}

/** The namespace and local part of a name in the DTD. */
export function expandName(
  { target, byPrefix }: Namespaces,
  name: string,
  position: TextPosition,
): ExpandedName {
  const prefix = prefixOf(name);
  if (prefix === "") {
    return { namespace: target, local: name };
  }
  const namespace = byPrefix.get(prefix);
  return namespace === undefined
    ? fail(
        `The namespace of the prefix "${prefix}" is not known: give it in the option namespaces`,
        position,
      )
    : { namespace, local: name.slice(prefix.length + 1) };
}

/** The prefix that the schema documents use for each namespace, unique in all of them. */
export function schemaPrefixes({ target, byPrefix }: Namespaces): ReadonlyMap<string, string> {
  const result = new Map([
    [XSD_NAMESPACE, "xs"],
    [XML_NAMESPACE, "xml"],
  ]);
  const taken = new Set(["xs", "xml", ...byPrefix.keys()]);
  const free = (base: string): string => {
    let prefix = base;
    for (let count = 2; taken.has(prefix); count++) {
      prefix = `${base}${count}`;
    }
    taken.add(prefix);
    return prefix;
  };
  for (const [prefix, namespace] of byPrefix) {
    if (!result.has(namespace)) {
      result.set(namespace, prefix === "xs" ? free("xs") : prefix);
    }
  }
  if (target !== "" && !result.has(target)) {
    result.set(target, free("t"));
  }
  return result;
}

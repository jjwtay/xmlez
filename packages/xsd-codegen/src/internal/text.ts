import type { XmlNode } from "@xmlez/adapter";
import type { Annotation } from "@xmlez/xsd";

const IDENTIFIER = /^[\p{ID_Start}_$][\p{ID_Continue}$\u200C\u200D]*$/u;

/** `first-name` → `FirstName`; always a valid identifier. Letters outside ASCII are kept. */
export function pascalCase(name: string): string {
  const words = name.split(/[^\p{ID_Continue}]+|_+/u).filter(Boolean);
  const joined = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  return /^[\p{ID_Start}_$]/u.test(joined) ? joined : `_${joined}`;
}

/** A property name for an XML name: kept when it is an identifier, else camel-cased. */
export function propertyName(name: string): string {
  if (IDENTIFIER.test(name)) {
    return name;
  }
  const pascal = pascalCase(name);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function textOf(nodes: readonly XmlNode[]): string {
  return nodes
    .map((node) => {
      if ("#text" in node) {
        return node["#text"];
      }
      const children = Object.entries(node).find(([key]) => key !== ":@")?.[1];
      return Array.isArray(children) ? textOf(children) : "";
    })
    .join("");
}

/** The text of an annotation's `<documentation>` elements, tidied for a JSDoc comment. */
export function documentationOf(annotation: Annotation | undefined): string | undefined {
  const parts = (annotation?.items ?? [])
    .filter((item) => item.kind === "documentation")
    .map((item) =>
      textOf(item.content ?? [])
        .split("\n")
        .map((line) => line.trim())
        .join("\n")
        .replaceAll(/\n{3,}/g, "\n\n")
        .trim(),
    )
    .filter(Boolean);
  return parts.length === 0 ? undefined : parts.join("\n\n");
}

/** Lines of a JSDoc comment, or none when there is nothing to say. */
export function jsDoc(indent: string, doc: string | undefined, tags: readonly string[]): string[] {
  const lines = (doc ?? "")
    .replaceAll("*/", "*\\/")
    .split("\n")
    .map((line) => (line.startsWith("@") ? `\\${line}` : line));
  const body = doc === undefined ? [...tags] : tags.length === 0 ? lines : [...lines, "", ...tags];
  if (body.length === 0) {
    return [];
  }
  if (body.length === 1) {
    return [`${indent}/** ${body[0] ?? ""} */`];
  }
  return [
    `${indent}/**`,
    ...body.map((line) => (line === "" ? `${indent} *` : `${indent} * ${line}`)),
    `${indent} */`,
  ];
}

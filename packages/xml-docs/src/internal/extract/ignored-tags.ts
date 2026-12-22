/** Finds `@xml*` tags in comments that TypeScript does not give to a declaration, and reports them. */

import type { Node } from "typescript/ast";
import { isPropertyDeclaration, isPropertySignatureDeclaration } from "typescript/ast/is";
import type { Type } from "typescript/sync";
import { declarationOf, lastDeclared } from "./declarations.js";
import type { Extraction } from "./state.js";

/** A tag, but not a name in code such as `` `@xmlText` ``. */
const XML_TAG = /[\s*]@(xml\w*)/;

interface IgnoredTag {
  readonly name: string;
  /** Where its comment starts. */
  readonly position: number;
}

/**
 * The tags in the comments between `start`, where some code ends, and the end
 * of its line. A comment belongs to the declaration after it only when it
 * starts after a line break.
 */
function tagsBehind(text: string, start: number): readonly IgnoredTag[] {
  const found: IgnoredTag[] = [];
  let position = start;
  for (;;) {
    while (text[position] === " " || text[position] === "\t") {
      position += 1;
    }
    const end = text.startsWith("/*", position) ? text.indexOf("*/", position + 2) : -1;
    if (end === -1) {
      return found;
    }
    const comment = text.slice(position, end);
    const name = comment.startsWith("/**") ? XML_TAG.exec(comment)?.[1] : undefined;
    if (name !== undefined) {
      found.push({ name, position });
    }
    position = end + 2;
  }
}

/** Reports the ignored tags before and behind a declaration, and tells whether there are any. */
export function reportIgnoredTags(state: Extraction, node: Node): boolean {
  const sourceFile = node.getSourceFile();
  const { text } = sourceFile;
  const tags = [
    // Comments at the start of the file belong to its first declaration.
    ...(node.pos === 0 ? [] : tagsBehind(text, node.pos)),
    ...tagsBehind(text, node.end),
  ];
  for (const { name, position } of tags) {
    state.reportOnceAt(
      sourceFile,
      position,
      `@${name} is ignored: start its comment on a new line`,
    );
  }
  return tags.length > 0;
}

/**
 * {@link reportIgnoredTags} for a property. The parameters of a constructor
 * can be properties too, but those do get a comment on the same line.
 */
export function reportIgnoredPropertyTags(state: Extraction, node: Node): boolean {
  return (
    (isPropertySignatureDeclaration(node) || isPropertyDeclaration(node)) &&
    reportIgnoredTags(state, node)
  );
}

/** {@link reportIgnoredPropertyTags} for every property of some types. */
export function reportIgnoredTagsIn(state: Extraction, types: readonly Type[]): boolean {
  const properties = types.flatMap((type) => state.checker.getPropertiesOfType(type));
  return (
    properties.filter((property) => {
      const node = declarationOf(state, lastDeclared(state, property));
      return node !== undefined && reportIgnoredPropertyTags(state, node);
    }).length > 0
  );
}

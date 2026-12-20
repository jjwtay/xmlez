/** Reads `@xsd*` annotations by name. */

import type { Annotation as TagAnnotation } from "@xmlez/xml-docs";

export function tag(annotations: readonly TagAnnotation[], name: string): string | undefined {
  return annotations.find((annotation) => annotation.name === name)?.text;
}

export function tags(annotations: readonly TagAnnotation[], name: string): string[] {
  return annotations
    .filter((annotation) => annotation.name === name)
    .map((annotation) => annotation.text);
}

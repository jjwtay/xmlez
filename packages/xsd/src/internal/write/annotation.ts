/** Builds `<annotation>` elements from documentation and appinfo text. */

import type { Annotation } from "../../model.js";

export function annotationOf(
  doc: string | undefined,
  appinfo: readonly string[] = [],
): Annotation | undefined {
  if (doc === undefined && appinfo.length === 0) {
    return undefined;
  }
  return {
    kind: "annotation",
    items: [
      ...appinfo.map((text) => ({ kind: "appinfo" as const, content: [{ "#text": text }] })),
      ...(doc === undefined
        ? []
        : [{ kind: "documentation" as const, content: [{ "#text": doc }] }]),
    ],
  };
}

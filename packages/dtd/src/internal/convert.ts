/** Converts a DTD to schema documents. */

import type { DtdDiagnostic, DtdToXsdOptions, DtdToXsdResult } from "../types.js";
import type { Dtd } from "./dtd.js";
import { readDtd } from "./read.js";
import { printDocument } from "./write/document.js";
import { addElement, addUndeclared } from "./write/elements.js";
import { findNamespaces } from "./write/namespaces.js";
import { createWriteState, type WriteState } from "./write/state.js";

/** The name of a file without its folder and extension, also of a URL. */
function baseName(location: string): string {
  const file = location.replace(/[?#].*$/, "").replace(/^.*[/\\]/, "");
  return file.replace(/(?<=.)\.[^.]*$/, "") || "schema";
}

function warnings({ elements, attributes }: Dtd, state: WriteState): readonly string[] {
  const { defaults } = state.namespaces;
  return [
    ...(defaults.length > 1
      ? [
          `The DTD has more than one default namespace (${defaults.join(", ")}): all elements without a prefix are put in the first`,
        ]
      : []),
    ...[...attributes.keys()]
      .filter((name) => !elements.has(name))
      .map((name) => `Attributes are declared for ${name}, which is not an element`),
    ...[...state.undeclared.keys()].map(
      (name) => `Element ${name} is used, but not declared: it can have any content`,
    ),
  ];
}

/**
 * Converts a DTD to XML Schema documents that mean the same, one for each
 * namespace. Generate types from the first one with `@xmlez/xsd-codegen`.
 *
 * The same DTD and options always give the same documents.
 *
 * @param location - The file path or URL of the DTD, passed to `load`.
 * @param options - How to load the DTD, and names and namespaces.
 * @returns The schema documents, and warnings about the DTD.
 * @throws {@link DtdError} when the DTD or a file it refers to cannot be read.
 *
 * @example
 * ```ts
 * import { readFile, writeFile } from "node:fs/promises";
 *
 * import { dtdToXsd } from "@xmlez/dtd";
 *
 * const { documents, diagnostics } = await dtdToXsd("schemas/library.dtd", {
 *   load: (location) => readFile(location, "utf8"),
 * });
 * for (const { message } of diagnostics) {
 *   console.warn(message);
 * }
 * for (const { location, xml } of documents) {
 *   await writeFile(`schemas/${location}`, xml);
 * }
 * ```
 */
export async function dtdToXsd(
  location: string,
  options: DtdToXsdOptions,
): Promise<DtdToXsdResult> {
  const dtd = await readDtd(location, options.load);
  const state = createWriteState(dtd, findNamespaces(dtd, options));
  for (const element of dtd.elements.values()) {
    addElement(state, element);
  }
  addUndeclared(state);
  const name = options.name ?? baseName(location);
  return {
    documents: [...state.documents.values()].map((parts) => printDocument(state, parts, name)),
    diagnostics: warnings(dtd, state).map((message): DtdDiagnostic => ({
      severity: "warning",
      message,
      location,
    })),
  };
}

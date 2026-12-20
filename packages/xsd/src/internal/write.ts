import { type DocumentModel, type ProgramOptions, extractModelFromFiles } from "@xmlez/xml-docs";
import type { GenerateXsdOptions, GenerateXsdResult } from "../types.js";
import { tag } from "./write/tags.js";
import { groupKey } from "./write/names.js";
import { writeAlias, writeType } from "./write/declarations.js";
import { holderNamespace, readHolder, readHolderNamespaces } from "./write/holders.js";
import { complexType } from "./write/complex-type.js";
import { results } from "./write/results.js";
import { WriterState } from "./write/state.js";

/** Reads the holders and namespaces, then writes every type and alias into its document. */
function run(state: WriterState): void {
  const holders = state.model.types.filter(
    (type) => tag(type.annotations, "xsdSchema") !== undefined,
  );
  for (const holder of holders) {
    readHolderNamespaces(state, holder);
  }
  for (const type of state.model.types) {
    if (type.namespace !== undefined) {
      state.bind(type.namespace.prefix, type.namespace.uri);
    }
    for (const field of type.fields) {
      if ("namespace" in field && field.namespace !== undefined) {
        state.bind(field.namespace.prefix, field.namespace.uri);
      }
    }
  }
  const firstRoot = state.model.types.find((type) => state.model.roots.has(type.name));
  state.mainNamespace =
    holders.length > 0
      ? holderNamespace(holders[0])
      : (firstRoot?.namespace?.uri ??
        state.model.types.find((type) => type.namespace !== undefined)?.namespace?.uri);
  for (const holder of holders) {
    readHolder(state, holder);
  }
  state.document(state.mainNamespace);

  // Groups with a definition are written from it, not from where they are used.
  for (const type of state.model.types) {
    const definition = tag(type.annotations, "xsdAttributeGroupDef");
    if (definition !== undefined) {
      state.attributeGroups.add(groupKey(state.resolve(definition, `type ${type.name}`)));
    }
  }
  for (const type of state.model.types) {
    writeType(state, type);
  }
  for (const alias of state.model.aliases) {
    writeAlias(state, alias);
  }
}

/**
 * Writes XML Schema documents for annotated TypeScript types, read with
 * `extractModel` from `@xmlez/xml-docs`.
 *
 * The `@xml*` tags give the elements and attributes, JSON Schema tags
 * (`@minimum`, `@pattern` …) refine their types, and `@xsd*` tags, as
 * `@xmlez/xsd-codegen` writes them with `roundTrip`, describe what
 * TypeScript cannot.
 *
 * @param model - The model `extractModel` returned.
 * @param options - The adapter that serializes the documents.
 * @returns One document per target namespace, and warnings about tags.
 */
export function generateXsd(model: DocumentModel, options: GenerateXsdOptions): GenerateXsdResult {
  const state = new WriterState(model, complexType);
  run(state);
  const documents = results(state, options.adapter);
  return { documents, diagnostics: state.diagnostics };
}

/**
 * Reads annotated TypeScript files (or a tsconfig's files) with
 * `extractModelFromFiles` from `@xmlez/xml-docs` and writes schema documents
 * for them, as {@link generateXsd} does. Problems reading the files are
 * returned as error diagnostics.
 *
 * @example
 * ```ts
 * import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
 * import { generateXsdFromFiles } from "@xmlez/xsd";
 *
 * const { documents } = generateXsdFromFiles({
 *   files: ["src/library.ts"],
 *   adapter: fastXmlParserAdapter,
 * });
 * for (const { location, xml } of documents) {
 *   console.log(location, xml);
 * }
 * ```
 */
export function generateXsdFromFiles(
  options: ProgramOptions & GenerateXsdOptions,
): GenerateXsdResult {
  const { model, diagnostics } = extractModelFromFiles(options);
  if (diagnostics.length > 0) {
    return {
      documents: [],
      diagnostics: diagnostics.map((diagnostic) => ({
        severity: "error",
        location: `${diagnostic.file}:${diagnostic.line}:${diagnostic.column}`,
        message: diagnostic.message,
      })),
    };
  }
  return generateXsd(model, options);
}

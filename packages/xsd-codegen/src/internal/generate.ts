import { type LoadSchemaSetOptions, type SchemaSet, loadSchemaSet } from "@xmlez/xsd";
import type { CodegenOptions, CodegenResult } from "../types.js";
import { isComplexElement } from "./generate/substitution.js";
import { elementContent } from "./generate/complex.js";
import { ensureAnonymous, ensureElement, ensureType } from "./generate/declarations.js";
import { addAttributeGroups, addHolders } from "./generate/holders.js";
import { settleInherited } from "./generate/inherited.js";
import { print } from "./generate/print.js";
import { GeneratorState } from "./generate/state.js";

/** Builds every declaration, in document order, and prints the module. */
function run(state: GeneratorState): string {
  const components = [...state.set.elements.values(), ...state.set.types.values()].toSorted(
    (a, b) => state.orderOf(a.node) - state.orderOf(b.node),
  );
  for (const { key, node } of components) {
    if (node.kind === "element") {
      if (
        node.abstract !== true &&
        isComplexElement(state, node, state.set.elements.get(key)?.document)
      ) {
        ensureElement(state, key);
      }
    } else {
      ensureType(state, key);
    }
  }
  if (state.roundTrip) {
    addAttributeGroups(state);
    addHolders(state);
  }
  settleInherited(state);
  return print(state);
}

/**
 * Generates TypeScript declarations for a schema set, annotated with
 * `@xmlez/xml-docs` tags so that xml-docs can generate a parser and builder,
 * and with ts-json-schema-generator tags for the schema's facets.
 *
 * Every non-abstract global element with complex content becomes a root
 * declaration; named types become interfaces (or object types) and type
 * aliases. Constructs the output cannot represent exactly are reported as
 * warnings.
 *
 * @param set - A schema set from `loadSchemaSet`.
 * @param options - The declaration style, and which tags to write.
 * @returns The module's code, and warnings.
 */
export function generateTypes(set: SchemaSet, options: CodegenOptions = {}): CodegenResult {
  const state = new GeneratorState(
    set,
    options.style ?? "interface",
    options.roundTrip ?? false,
    options.jsonSchema ?? true,
    new Map(Object.entries(options.kindPrefixes ?? {})),
    new Map(Object.entries(options.kindNames ?? {})),
    (self) => ({
      type: (key) => ensureType(self, key),
      element: (key) => ensureElement(self, key),
      anonymous: (node, hint, context) => ensureAnonymous(self, node, hint, context),
      elementContent: (node, context) => elementContent(self, node, context),
    }),
  );
  const code = run(state);
  return { code, diagnostics: state.diagnostics };
}

/**
 * Loads a schema with `loadSchemaSet` and generates declarations for it, as
 * {@link generateTypes} does; diagnostics of both are returned, the loader's
 * first.
 *
 * @param location - The schema's location, passed to `options.load`.
 * @param options - How to load documents, and the generator's options.
 * @example
 * ```ts
 * import { readFile, writeFile } from "node:fs/promises";
 * import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
 * import { generateTypesFromXsd } from "@xmlez/xsd-codegen";
 *
 * const { code, diagnostics } = await generateTypesFromXsd("schemas/library.xsd", {
 *   adapter: fastXmlParserAdapter,
 *   load: (location) => readFile(location, "utf8"),
 * });
 * await writeFile("src/library.ts", code);
 * ```
 */
export async function generateTypesFromXsd(
  location: string,
  options: CodegenOptions & LoadSchemaSetOptions,
): Promise<CodegenResult> {
  const set = await loadSchemaSet(location, options);
  const result = generateTypes(set, options);
  return { code: result.code, diagnostics: [...set.diagnostics, ...result.diagnostics] };
}

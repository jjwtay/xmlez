import {
  type ComplexType,
  type LoadSchemaSetOptions,
  type SchemaSet,
  loadSchemaSet,
} from "@xmlez/xsd";
import type { CodegenOptions, CodegenResult } from "../types.js";
import { isComplexElement } from "./generate/substitution.js";
import { elementContent } from "./generate/complex.js";
import { ensureAnonymous, ensureElement, ensureType } from "./generate/declarations.js";
import { addAttributeGroups, addHolders } from "./generate/holders.js";
import { settleInherited } from "./generate/inherited.js";
import { settleMixedText } from "./generate/mixed-text.js";
import { orderedMessage } from "./generate/ordered-advice.js";
import {
  EVERY,
  type OrderProblem,
  orderProblem,
  typesNamed,
  typesToOrder,
} from "./generate/ordered-types.js";
import { separateOriginals } from "./generate/originals.js";
import { print } from "./generate/print.js";
import { GeneratorState, UNNAMED } from "./generate/state.js";

/** What a run gave, and what it knew. */
interface Attempt {
  readonly code: string;
  readonly state: GeneratorState;
}

/** What the names in the option `ordered` gave, and the first that cannot be ordered. */
interface OrderedAttempt extends Attempt {
  readonly problem: OrderProblem | undefined;
}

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
    } else if (
      node.kind === "complexType" ||
      state.roundTrip ||
      !state.separated.originals.has(key)
    ) {
      ensureType(state, key);
    }
  }
  if (state.roundTrip) {
    addAttributeGroups(state);
    addHolders(state);
  }
  settleMixedText(state);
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
 * @throws When `ordered` names a type that is unknown, or that it cannot order.
 */
export function generateTypes(set: SchemaSet, options: CodegenOptions = {}): CodegenResult {
  const names = options.ordered ?? [];
  if (names.length > 0 && options.roundTrip === true) {
    throw new Error("ordered cannot be used together with roundTrip");
  }
  const { set: separated, ...originals } = separateOriginals(set);
  const attempt = (
    othersNames: ReadonlySet<string> | undefined,
    ordered: ReadonlySet<ComplexType>,
  ): Attempt => {
    const state = new GeneratorState(
      separated,
      options.style ?? "interface",
      options.roundTrip ?? false,
      options.jsonSchema ?? true,
      new Map(Object.entries(options.kindPrefixes ?? {})),
      new Map(Object.entries(options.kindNames ?? {})),
      options.nilAttributes === "keep",
      options.openGroups ?? false,
      options.numbers ?? "native",
      ordered,
      (self) => ({
        type: (key) => ensureType(self, key),
        element: (key) => ensureElement(self, key),
        anonymous: (node, hint, context) => ensureAnonymous(self, node, hint, context),
        elementContent: (node, context) => elementContent(self, node, context),
      }),
      originals,
      othersNames,
    );
    return { code: run(state), state };
  };
  // Which types lose an order is known when they are generated without the option.
  const losesOrder =
    names.length === 0 ? new Set<ComplexType>() : attempt(undefined, new Set()).state.losesOrder;
  const attemptWith = (orderedNames: readonly string[]): OrderedAttempt => {
    const named = typesNamed(separated, orderedNames);
    let ordered = typesToOrder(separated, orderedNames, named, originals.originals, losesOrder);
    // An extension can lose an order that it had, when its base type is ordered.
    for (let size = orderedNames.includes(EVERY) ? 0 : ordered.size; size < ordered.size;) {
      size = ordered.size;
      ordered = new Set([...ordered, ...attempt(undefined, ordered).state.losesOrder]);
    }
    // The originals of xs:redefine are named last. Inline types get their names
    // while generating, so it takes a first run to know all of the others.
    const others =
      originals.originals.size === 0
        ? new Set<string>()
        : new Set(
            [...attempt(undefined, ordered).state.names].filter((name) => !name.includes(UNNAMED)),
          );
    const result = attempt(others, ordered);
    return { ...result, problem: orderProblem(result.state, named, losesOrder) };
  };
  const { code, state, problem } = attemptWith(names);
  if (problem !== undefined) {
    throw new Error(orderedMessage(names, problem, (more) => attemptWith(more).problem));
  }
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

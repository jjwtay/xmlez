/** Emits a root type's `parse` and `build` functions. */

import type { TypeModel } from "../model.js";
import { readName, writeName } from "./names.js";
import type { EmitContext } from "./context.js";

export function emitRoot(
  type: TypeModel,
  rootName: string,
  context: EmitContext,
  declarations: Readonly<Record<string, string>>,
): string {
  const typeRef = context.typeRef(type.name);
  const written = `write${type.name}(value, ${JSON.stringify(writeName(type.namespace, rootName))})`;
  const declared =
    Object.keys(declarations).length === 0
      ? written
      : `declareNamespaces(${written}, ${JSON.stringify(declarations)})`;
  const element = context.marks ? `settle(${declared}, NAMESPACES, false)` : declared;
  return [
    `/** Parses a \`<${writeName(type.namespace, rootName)}>\` document. */`,
    `export function parse${type.name}(`,
    "  xml: string,",
    "  adapter: XmlAdapter,",
    "  options: XmlReadOptions = {},",
    `): ${typeRef} {`,
    `  return rootOf(xml, adapter, ${JSON.stringify(readName(type.namespace, rootName))}, read${type.name}, options);`,
    "}",
    "",
    `/** Builds a \`<${writeName(type.namespace, rootName)}>\` document. */`,
    `export function build${type.name}(value: ${typeRef}, adapter: XmlAdapter): string {`,
    `  return adapter.serialize([${element}]);`,
    "}",
  ].join("\n");
}

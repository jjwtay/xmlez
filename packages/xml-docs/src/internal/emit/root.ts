/** Emits a root type's `parse` and `build` functions. */

import type { TypeModel } from "../model.js";
import { nameOf, readName, writeName } from "./names.js";
import type { EmitContext } from "./context.js";

export function emitRoot(type: TypeModel, rootName: string, context: EmitContext): string {
  const typeRef = context.typeRef(type.name);
  const written = `write${type.name}(value, ${JSON.stringify(writeName(type.namespace, rootName))})`;
  const element = context.namespaced
    ? `${context.marks ? "settledRoot" : "namedRoot"}(${written}, namesOf(options))`
    : written;
  return [
    `/** Parses a \`<${writeName(type.namespace, rootName)}>\` document. */`,
    `export function parse${type.name}(`,
    "  xml: string,",
    "  adapter: XmlAdapter,",
    "  options: XmlReadOptions = {},",
    `): ${typeRef} {`,
    `  return rootOf(xml, adapter, ${nameOf(readName(type.namespace, rootName), context)}, read${type.name}, options);`,
    "}",
    "",
    `/** Builds a \`<${writeName(type.namespace, rootName)}>\` document. */`,
    `export function build${type.name}(`,
    `  value: ${typeRef},`,
    "  adapter: XmlAdapter,",
    `  ${context.namespaced ? "options" : "_options"}: XmlWriteOptions = {},`,
    "): string {",
    `  return adapter.serialize([${element}]);`,
    "}",
  ].join("\n");
}

import {
  isClassDeclaration,
  isInterfaceDeclaration,
  isTypeAliasDeclaration,
} from "typescript/ast/is";
import type { Program } from "typescript/sync";
import { namespacesOf } from "./model.js";
import type { ExtractOptions, ExtractResult } from "./extract/options.js";
import { TYPE_TAGS, tagText } from "./extract/tag-names.js";
import { validName } from "./extract/xml-names.js";
import { xmlTags } from "./extract/jsdoc.js";
import { reportIgnoredTags } from "./extract/ignored-tags.js";
import { exportedNames } from "./extract/declarations.js";
import { describe } from "./extract/describe.js";
import { reportNilAlone } from "./extract/nil-members.js";
import { collect } from "./extract/collect.js";
import { reportWrongDefaults } from "./extract/xml-defaults.js";
import { Extraction } from "./extract/state.js";

/** Collects the files' exported types, describes those in use, and checks them together. */
function run(state: Extraction): ExtractResult {
  for (const file of state.files) {
    const sourceFile = state.program.getSourceFile(file);
    if (sourceFile === undefined) {
      state.diagnostics.push({
        file,
        line: 1,
        column: 1,
        message: "File is not part of the program",
      });
      continue;
    }
    for (const statement of sourceFile.statements) {
      if (
        !isInterfaceDeclaration(statement) &&
        !isTypeAliasDeclaration(statement) &&
        !(isClassDeclaration(statement) && statement.name !== undefined)
      ) {
        continue;
      }
      reportIgnoredTags(state, statement);
      const name = statement.name;
      if (name === undefined) {
        continue;
      }
      const symbol = state.checker.getSymbolAtLocation(name);
      if (symbol === undefined) {
        continue;
      }
      const tags = xmlTags(state, symbol);
      const unknown = tags.find((tag) => !TYPE_TAGS.has(tag.name));
      if (unknown !== undefined) {
        state.report(statement, `Unknown tag @${unknown.name}`);
        continue;
      }
      const rootTag = tags.find((tag) => tag.name === "xmlRoot");
      if (rootTag === undefined) {
        if (state.options.all === true) {
          collect(state, statement, symbol, sourceFile);
        }
        continue;
      }
      const rootName = tagText(rootTag) || symbol.name;
      if (!validName(state, rootName, statement)) {
        continue;
      }
      if ((statement.typeParameters?.length ?? 0) > 0) {
        state.report(statement, "Generic types are not supported");
        continue;
      }
      if (!exportedNames(state, sourceFile).has(symbol.name)) {
        state.report(statement, `Type '${symbol.name}' must be exported`);
        continue;
      }
      if (!state.declarations.has(symbol.name)) {
        state.declarations.set(symbol.name, statement);
        state.queue.push({ name: symbol.name, symbol, node: statement });
      }
      state.roots.set(symbol.name, rootName);
    }
  }

  for (let index = 0; index < state.queue.length; index++) {
    const entry = state.queue[index];
    if (entry !== undefined) {
      state.types.set(entry.name, describe(state, entry.name, entry.symbol, entry.node));
    }
  }

  reportNilAlone(state);

  // A prefix is declared once on the root, so it must mean the same namespace everywhere.
  const prefixes = new Map<string, string>();
  for (const type of state.types.values()) {
    for (const namespace of namespacesOf(type)) {
      const { prefix, uri } = namespace;
      const bound = prefixes.get(prefix);
      if (bound !== undefined && bound !== uri) {
        const node = state.declarations.get(type.name);
        if (node !== undefined) {
          state.report(node, `Prefix "${prefix}" is bound to both "${bound}" and "${uri}"`);
        }
      }
      prefixes.set(prefix, bound ?? uri);
    }
  }
  for (const [typeName, rootName] of state.roots) {
    const node = state.declarations.get(typeName);
    if (
      state.types.get(typeName)?.namespace !== undefined &&
      rootName.includes(":") &&
      node !== undefined
    ) {
      state.report(node, `Prefixed name "${rootName}" cannot be used in a namespace`);
    }
  }

  reportWrongDefaults(state);

  const [firstFile] = state.files;
  if (
    state.options.all !== true &&
    state.roots.size === 0 &&
    state.diagnostics.length === 0 &&
    firstFile !== undefined
  ) {
    state.diagnostics.push({
      file: firstFile,
      line: 1,
      column: 1,
      message: "No @xmlRoot types found",
    });
  }

  return {
    model: { types: [...state.types.values()], aliases: state.aliases, roots: state.roots },
    diagnostics: state.diagnostics,
  };
}

/** Reads `@xml*` annotations from a program into a {@link DocumentModel}. */
export function extract(
  program: Program,
  files: readonly string[],
  options: ExtractOptions = {},
): ExtractResult {
  return run(new Extraction(program, files, options));
}

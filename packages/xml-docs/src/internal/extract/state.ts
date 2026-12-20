/** The state of one extraction: the program, the types found so far and the problems reported. */

import type { Node } from "typescript/ast";
import type { Checker, Program, Project, Symbol as TsSymbol } from "typescript/sync";
import type { XmlDocsDiagnostic } from "../../types.js";
import type { AliasModel, Namespace, TypeModel } from "../model.js";
import type { ExtractOptions } from "./options.js";

/** What one extraction knows so far: the program, the types found and the problems reported. */
export class Extraction {
  readonly project: Project;

  readonly checker: Checker;

  readonly diagnostics: XmlDocsDiagnostic[] = [];

  readonly types = new Map<string, TypeModel>();

  readonly declarations = new Map<string, Node>();

  readonly queue: { readonly name: string; readonly symbol: TsSymbol; readonly node: Node }[] = [];

  readonly roots = new Map<string, string>();

  readonly exportsByFile = new Map<string, ReadonlySet<string>>();

  /** What `typeNamespaceOf` found, by type. */
  readonly typeNamespaces = new Map<TsSymbol, Namespace | undefined>();

  /** What `ancestryOf` found, by type. */
  readonly ancestry = new Map<TsSymbol, number>();

  readonly aliases: AliasModel[] = [];

  constructor(
    readonly program: Program,
    readonly files: readonly string[],
    readonly options: ExtractOptions,
  ) {
    this.project = program.getProject();
    this.checker = this.project.checker;
  }

  report(node: Node, message: string): void {
    const sourceFile = node.getSourceFile();
    const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile, true));
    this.diagnostics.push({
      file: sourceFile.fileName,
      line: position.line + 1,
      column: position.character + 1,
      message,
    });
  }
}

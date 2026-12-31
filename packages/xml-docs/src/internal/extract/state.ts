/** The state of one extraction: the program, the types found so far and the problems reported. */

import type { Node, SourceFile } from "typescript/ast";
import type { Checker, Program, Project, Symbol as TsSymbol } from "typescript/sync";
import type { XmlDocsDiagnostic } from "../../types.js";
import type { AliasModel, FilledField, Namespace, TypeModel } from "../model.js";
import type { ExtractOptions } from "./options.js";

function diagnosticAt(
  sourceFile: SourceFile,
  position: number,
  message: string,
): XmlDocsDiagnostic {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(position);
  return { file: sourceFile.fileName, line: line + 1, column: character + 1, message };
}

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

  /** Types with `@xmlNil` and no `@xmlKind`, which only have a meaning beside another type. */
  readonly nilWithoutKind = new Map<string, Node>();

  /** Types that are the nil member beside another type. */
  readonly nilMembers = new Set<string>();

  /** The properties that have a type with `@xmlNil` on its own, by the type's name. */
  readonly nilAlone: { readonly name: string; readonly node: Node }[] = [];

  /** The properties with `@xmlDefault`, to check when all types are known. */
  readonly xmlDefaults: {
    readonly field: FilledField & { readonly xmlDefault: string };
    readonly node: Node;
  }[] = [];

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
    this.diagnostics.push(diagnosticAt(sourceFile, node.getStart(sourceFile, true), message));
  }

  /** Reports a problem at a position, unless it was before: types share what they inherit. */
  reportOnceAt(sourceFile: SourceFile, position: number, message: string): void {
    const diagnostic = diagnosticAt(sourceFile, position, message);
    const { file, line, column } = diagnostic;
    if (
      !this.diagnostics.some(
        (other) =>
          other.file === file &&
          other.line === line &&
          other.column === column &&
          other.message === message,
      )
    ) {
      this.diagnostics.push(diagnostic);
    }
  }
}

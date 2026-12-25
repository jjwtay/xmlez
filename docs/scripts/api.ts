/**
 * Generates the API reference pages of the documentation site from the
 * TSDoc comments in each package's source.
 *
 * Each package's public API is what its `src/index.ts` exports. The exports
 * are read with the TypeScript 7 API (`typescript/sync`), following
 * re-exports to the declarations, and each doc comment is read as written,
 * so `{@link}` references become links between pages.
 *
 * Run `npm run docs:api` (part of `npm run docs:build` and `docs:dev`) to
 * write `docs/api/*.md`. It exits with 1 when an export has no doc comment.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Node, SourceFile } from "typescript/ast";
import { getCombinedModifierFlags, ModifierFlags } from "typescript/ast";
import {
  isClassDeclaration,
  isConstructorDeclaration,
  isFunctionDeclaration,
  isInterfaceDeclaration,
  isMethodDeclaration,
  isVariableDeclaration,
} from "typescript/ast/is";
import {
  API,
  type Checker,
  type Project,
  type Symbol as TsSymbol,
  SymbolFlags,
} from "typescript/sync";

/** A package to document: where it is, and how to group its exports. */
export interface ApiPackageEntry {
  /** The npm package name, such as `@xmlez/xsd`. */
  readonly name: string;
  /** The page's file name under `docs/api/`, such as `xsd`. */
  readonly slug: string;
  /** The package directory, relative to the repository root. */
  readonly dir: string;
  /**
   * Sections for exports declared in particular files (relative to `dir`),
   * listed after the usual Functions, Classes, Constants, Interfaces and Types.
   */
  readonly categories?: Readonly<Record<string, string>>;
}

/** A doc comment as written: its text before the first tag, and its tags. */
export interface ApiDoc {
  /** The description, in Markdown with TSDoc inline tags such as `{@link}`. */
  readonly summary: string;
  /** Block tags in order, such as `{ name: "param", text: "a - The first number." }`. */
  readonly tags: readonly ApiTag[];
}

/** A block tag of a doc comment, without its `@`. */
export interface ApiTag {
  readonly name: string;
  readonly text: string;
}

/** A property, method or constructor of an exported interface or class. */
export interface ApiMember {
  readonly name: string;
  /** The member as declared, without its doc comment and trailing `;`. */
  readonly signature: string;
  readonly doc: ApiDoc;
}

/** What kind of declaration an export is. */
export type ApiExportKind = "function" | "class" | "variable" | "interface" | "type";

/** One export of a package's entry point. */
export interface ApiExport {
  readonly name: string;
  readonly kind: ApiExportKind;
  /** A section name from {@link ApiPackageEntry.categories}, if any. */
  readonly category?: string;
  /** The declaration without its body, doc comments or `export` keyword. */
  readonly signature: string;
  readonly doc: ApiDoc;
  /** Own members of an interface or class, in source order; public ones only. */
  readonly members: readonly ApiMember[];
  /** Where it is declared: a path relative to the repository root, and a 1-based line. */
  readonly source: { readonly file: string; readonly line: number };
}

/** A package's documented API. */
export interface ApiPackage {
  readonly name: string;
  readonly slug: string;
  /** The `description` from its package.json. */
  readonly description: string;
  readonly exports: readonly ApiExport[];
}

/** Options for {@link extractApi}. */
export interface ExtractApiOptions {
  /** The repository root, whose `tsconfig.json` gives the compiler options. */
  readonly root: string;
}

/** Options for {@link renderApiPage}. */
export interface RenderApiOptions {
  /** The GitHub repository URL, for links to the source. */
  readonly repository: string;
  /** The branch the source links point at. Defaults to `main`. */
  readonly branch?: string;
}

/** The packages the site documents, in sidebar order. */
export const API_PACKAGES: readonly ApiPackageEntry[] = [
  {
    name: "@xmlez/xml-docs",
    slug: "xml-docs",
    dir: "packages/xml-docs",
    categories: { "src/internal/model.ts": "Document model" },
  },
  {
    name: "@xmlez/xsd",
    slug: "xsd",
    dir: "packages/xsd",
    categories: { "src/model.ts": "Schema model" },
  },
  { name: "@xmlez/xsd-codegen", slug: "xsd-codegen", dir: "packages/xsd-codegen" },
  { name: "@xmlez/dtd", slug: "dtd", dir: "packages/dtd" },
  { name: "@xmlez/adapter", slug: "adapter", dir: "packages/adapter" },
  {
    name: "@xmlez/adapter-fast-xml-parser",
    slug: "adapter-fast-xml-parser",
    dir: "packages/adapter-fast-xml-parser",
  },
  {
    name: "@xmlez/adapter-domparser",
    slug: "adapter-domparser",
    dir: "packages/adapter-domparser",
  },
  { name: "@xmlez/adapter-sax", slug: "adapter-sax", dir: "packages/adapter-sax" },
];

/** The repository the site links to. */
export const REPOSITORY = "https://github.com/jjwtay/xmlez";

const KIND_SECTIONS: readonly (readonly [ApiExportKind, string])[] = [
  ["function", "Functions"],
  ["class", "Classes"],
  ["variable", "Constants"],
  ["interface", "Interfaces"],
  ["type", "Types"],
];

/**
 * Reads the exports of each package's `src/index.ts`, with one TypeScript
 * program for all of them.
 */
export function extractApi(
  entries: readonly ApiPackageEntry[],
  options: ExtractApiOptions,
): ApiPackage[] {
  const api = new API({ cwd: options.root });
  try {
    const config = api.parseConfigFile(path.join(options.root, "tsconfig.json"));
    const indexFiles = entries.map((entry) => path.join(options.root, entry.dir, "src/index.ts"));
    const program = api.createProgram(indexFiles, config.options);
    const project = program.getProject();
    return entries.map((entry, index) => {
      const file = indexFiles[index] ?? "";
      const sourceFile = program.getSourceFile(file);
      if (sourceFile === undefined) {
        throw new Error(`${file} is not in the program`);
      }
      return {
        name: entry.name,
        slug: entry.slug,
        description: packageDescription(path.join(options.root, entry.dir)),
        exports: exportsOf(sourceFile, project, entry, options.root),
      };
    });
  } finally {
    api.close();
  }
}

/** The names of exports that have no doc comment. */
export function undocumented(pkg: ApiPackage): string[] {
  return pkg.exports.filter((entry) => entry.doc.summary === "").map((entry) => entry.name);
}

function packageDescription(dir: string): string {
  const json: unknown = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  const description: unknown =
    typeof json === "object" && json !== null ? Reflect.get(json, "description") : undefined;
  return typeof description === "string" ? description : "";
}

function exportsOf(
  sourceFile: SourceFile,
  project: Project,
  entry: ApiPackageEntry,
  root: string,
): ApiExport[] {
  const checker: Checker = project.checker;
  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (moduleSymbol === undefined) {
    return [];
  }
  const categories = new Map(
    Object.entries(entry.categories ?? {}).map(([file, name]) => [
      path.join(root, entry.dir, file),
      name,
    ]),
  );
  const result: ApiExport[] = [];
  for (const symbol of checker.getExportsOfModule(moduleSymbol)) {
    const target =
      (symbol.flags & SymbolFlags.Alias) === 0 ? symbol : checker.getAliasedSymbol(symbol);
    const declarations = target.declarations.flatMap((handle): Node[] => {
      const node = handle.resolve(project);
      return node === undefined ? [] : [node];
    });
    const first = declarations[0];
    if (first === undefined) {
      continue;
    }
    const file = first.getSourceFile();
    const statement = statementOf(first);
    const category = categories.get(file.fileName);
    result.push({
      name: symbol.name,
      kind: kindOf(first),
      ...(category === undefined ? {} : { category }),
      signature: signatureOf(declarations, file, checker, target),
      doc: docOf(declarations.map(statementOf), file),
      members: membersOf(first, file),
      source: {
        file: path.relative(root, file.fileName).split(path.sep).join("/"),
        line: file.getLineAndCharacterOfPosition(statement.getStart(file)).line + 1,
      },
    });
  }
  return result;
}

function kindOf(node: Node): ApiExportKind {
  if (isFunctionDeclaration(node)) {
    return "function";
  }
  if (isClassDeclaration(node)) {
    return "class";
  }
  if (isVariableDeclaration(node)) {
    return "variable";
  }
  if (isInterfaceDeclaration(node)) {
    return "interface";
  }
  return "type";
}

/** The node a declaration's doc comment is attached to: a variable's statement. */
function statementOf(node: Node): Node {
  return isVariableDeclaration(node) ? (node.parent.parent ?? node) : node;
}

function sourceText(node: Node, file: SourceFile, end: number = node.end): string {
  return file.text.slice(node.getStart(file), end);
}

/** Drops `export`, `default` and `declare`, and the doc comments inside. */
function cleanDeclaration(text: string): string {
  return stripDocComments(text.replace(/^(?:(?:export|default|declare)\s+)+/, "")).trim();
}

function stripDocComments(text: string): string {
  return text
    .replace(/^[ \t]*\/\*\*[\s\S]*?\*\/[ \t]*\r?\n/gm, "")
    .replace(/\/\*\*[\s\S]*?\*\/[ \t]*/g, "");
}

function signatureOf(
  declarations: readonly Node[],
  file: SourceFile,
  checker: Checker,
  symbol: TsSymbol,
): string {
  const first = declarations[0];
  if (first === undefined) {
    return "";
  }
  if (isFunctionDeclaration(first)) {
    const overloads = declarations.filter(
      (node) => isFunctionDeclaration(node) && node.body === undefined,
    );
    return (overloads.length > 0 ? overloads : [first])
      .map((node) =>
        cleanDeclaration(
          isFunctionDeclaration(node) && node.body !== undefined
            ? sourceText(node, file, node.body.pos)
            : sourceText(node, file),
        ).replace(/;$/, ""),
      )
      .join("\n");
  }
  if (isVariableDeclaration(first)) {
    const type =
      first.type === undefined
        ? checker.typeToString(checker.getTypeOfSymbol(symbol))
        : sourceText(first.type, file);
    return `const ${first.name.getText(file)}: ${type}`;
  }
  if (isClassDeclaration(first)) {
    const text = sourceText(first, file);
    const open = first.members.pos - first.getStart(file);
    return cleanDeclaration(text.slice(0, open).replace(/\{\s*$/, ""));
  }
  return cleanDeclaration(sourceText(first, file));
}

function membersOf(node: Node, file: SourceFile): ApiMember[] {
  if (!isInterfaceDeclaration(node) && !isClassDeclaration(node)) {
    return [];
  }
  const members: ApiMember[] = [];
  for (const member of node.members) {
    const flags = getCombinedModifierFlags(member);
    if ((flags & (ModifierFlags.Private | ModifierFlags.Protected)) !== 0) {
      continue;
    }
    const name = isConstructorDeclaration(member) ? "constructor" : memberName(member, file);
    if (name.startsWith("#")) {
      continue;
    }
    const body =
      isConstructorDeclaration(member) || isMethodDeclaration(member) ? member.body : undefined;
    const text = sourceText(member, file, body === undefined ? member.end : body.pos);
    members.push({
      name,
      signature: stripDocComments(text).trim().replace(/[;,]$/, "").replace(/\s+/g, " "),
      doc: docOf([member], file),
    });
  }
  return members;
}

/** A member's name as written, from the text between its modifiers and its type. */
function memberName(member: Node, file: SourceFile): string {
  const text = stripDocComments(sourceText(member, file));
  const match =
    /^(?:(?:readonly|static|public|abstract|declare|override|accessor|get|set|async)\s+)*(\[[^\]]*\]|#?[\w$]+|"[^"]*"|'[^']*')/.exec(
      text.trim(),
    );
  return match?.[1] ?? "";
}

/** The last doc comment before the first of `nodes` that has one. */
function docOf(nodes: readonly Node[], file: SourceFile): ApiDoc {
  for (const node of nodes) {
    const leading = file.text.slice(node.pos, node.getStart(file));
    const comments = [...leading.matchAll(/\/\*\*([\s\S]*?)\*\//g)];
    const last = comments.at(-1)?.[1];
    if (last !== undefined) {
      return parseDocComment(last);
    }
  }
  return { summary: "", tags: [] };
}

/** Splits the inside of a `/** … *\/` comment into its summary and block tags. */
function parseDocComment(body: string): ApiDoc {
  const lines = body.split(/\r?\n/).map((line) => line.replace(/^\s*\* ?/, ""));
  const summary: string[] = [];
  const tags: { name: string; lines: string[] }[] = [];
  let fenced = false;
  for (const line of lines) {
    const [before, ...starts] = fenced ? [line] : splitTags(line);
    (tags.at(-1)?.lines ?? summary).push(before ?? "");
    for (const start of starts) {
      tags.push({ name: start.name, lines: [start.text] });
    }
    if (line.trim().startsWith("```")) {
      fenced = !fenced;
    }
  }
  return {
    summary: summary.join("\n").trim(),
    tags: tags.map((tag) => ({ name: tag.name, text: tag.lines.join("\n").trim() })),
  };
}

/**
 * Splits a comment line where block tags start: an `@name` at the start of
 * the line or after whitespace, outside inline code, as TypeScript reads them.
 * Returns the text before the first tag, then each tag with its text.
 */
function splitTags(line: string): [string, ...{ readonly name: string; readonly text: string }[]] {
  const starts: { index: number; name: string; end: number }[] = [];
  let inCode = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === "`") {
      inCode = !inCode;
    } else if (char === "@" && !inCode && (index === 0 || /\s/.test(line[index - 1] ?? ""))) {
      const name = /^@([A-Za-z]\w*)/.exec(line.slice(index))?.[1];
      if (name !== undefined) {
        starts.push({ index, name, end: index + 1 + name.length });
      }
    }
  }
  const first = starts[0];
  const before = first === undefined ? line : line.slice(0, first.index).trimEnd();
  return [
    before,
    ...starts.map((start, i) => ({
      name: start.name,
      text: line.slice(start.end, starts[i + 1]?.index ?? line.length).trim(),
    })),
  ];
}

/** Writes a package's API reference page, in VitePress Markdown. */
export function renderApiPage(
  pkg: ApiPackage,
  all: readonly ApiPackage[],
  options: RenderApiOptions,
): string {
  const owners = new Map<string, ApiPackage>();
  for (const other of all) {
    for (const entry of other.exports) {
      if (!owners.has(entry.name) || other === pkg) {
        owners.set(entry.name, other);
      }
    }
  }
  const link = (text: string): string => linkify(text, pkg, owners);
  const sourceUrl = (source: ApiExport["source"]): string =>
    `${options.repository}/blob/${options.branch ?? "main"}/${source.file}#L${source.line}`;

  const sections: string[] = [`# ${pkg.name}`, pkg.description];
  const groups: (readonly [string, readonly ApiExport[]])[] = KIND_SECTIONS.map(
    ([kind, title]) =>
      [
        title,
        pkg.exports.filter((entry) => entry.category === undefined && entry.kind === kind),
      ] as const,
  );
  const categories = [
    ...new Set(
      pkg.exports.flatMap((entry) => (entry.category === undefined ? [] : [entry.category])),
    ),
  ];
  for (const category of categories) {
    groups.push([category, pkg.exports.filter((entry) => entry.category === category)]);
  }
  for (const [title, entries] of groups) {
    if (entries.length === 0) {
      continue;
    }
    sections.push(`## ${title}`);
    for (const entry of entries) {
      sections.push(...renderExport(entry, link, sourceUrl(entry.source)));
    }
  }
  return `${sections.filter((section) => section !== "").join("\n\n")}\n`;
}

function renderExport(entry: ApiExport, link: (text: string) => string, source: string): string[] {
  // VitePress slugifies headings and link hashes alike, so `#Name` links find `### Name`.
  const parts: string[] = [`### ${entry.name}`];
  const tags = (name: string): ApiTag[] => entry.doc.tags.filter((tag) => tag.name === name);
  if (entry.doc.summary !== "") {
    parts.push(link(entry.doc.summary));
  }
  for (const remark of tags("remarks")) {
    parts.push(link(remark.text));
  }
  for (const deprecated of tags("deprecated")) {
    parts.push(`::: warning Deprecated\n${link(deprecated.text)}\n:::`);
  }
  parts.push(fence(entry.signature));
  const parameters = [...tags("typeParam"), ...tags("param")];
  if (parameters.length > 0) {
    const rows = parameters.map((tag) => {
      const [, name = "", description = ""] = /^(\S+)\s*(?:-\s*)?([\s\S]*)$/.exec(tag.text) ?? [];
      return `| \`${name}\` | ${tableCell(link(description))} |`;
    });
    parts.push(
      ["**Parameters:**", "", "| Parameter | Description |", "| --- | --- |", ...rows].join("\n"),
    );
  }
  for (const returns of tags("returns")) {
    parts.push(`**Returns:** ${link(returns.text)}`);
  }
  for (const throws of tags("throws")) {
    parts.push(`**Throws:** ${link(throws.text)}`);
  }
  if (entry.members.length > 0) {
    const title = entry.kind === "class" ? "**Members:**" : "**Properties:**";
    parts.push(
      [title, "", ...entry.members.map((member) => renderMember(member, link))].join("\n"),
    );
  }
  for (const example of tags("example")) {
    const code = example.text.startsWith("```") ? example.text : fence(example.text);
    parts.push(`**Example:**\n\n${code}`);
  }
  const see = tags("see").map((tag) => link(tag.text));
  if (see.length > 0) {
    parts.push(`**See also:** ${see.join(", ")}`);
  }
  parts.push(`[Source](${source})`);
  return parts;
}

function renderMember(member: ApiMember, link: (text: string) => string): string {
  const defaults = member.doc.tags.filter(
    (tag) => tag.name === "defaultValue" || tag.name === "default",
  );
  const text = [
    member.doc.summary,
    ...defaults.map((tag) => `Default: ${tag.text.replace(/\.$/, "")}.`),
  ]
    .filter((part) => part !== "")
    .join(" ");
  const item = `- \`${member.signature}\``;
  return text === "" ? item : `${item}: ${link(text).replace(/\n/g, "\n  ")}`;
}

function fence(code: string): string {
  return `\`\`\`ts\n${code}\n\`\`\``;
}

function tableCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n+/g, " ");
}

/** Turns `{@link Name}`, `{@link Name.member}` and `{@link Name | label}` into links. */
function linkify(text: string, pkg: ApiPackage, owners: ReadonlyMap<string, ApiPackage>): string {
  return text.replace(
    /\{@link(?:code|plain)?\s+([^\s|}]+)(?:\s*\|\s*([^}]+)|\s+([^}]+))?\}/g,
    (_match, target: string, piped: string | undefined, spaced: string | undefined) => {
      const label = (piped ?? spaced)?.trim();
      if (/^https?:\/\//.test(target)) {
        return `[${label ?? target}](${target})`;
      }
      const owner = owners.get(target.split(".")[0] ?? target);
      const rendered = label ?? `\`${target}\``;
      if (owner === undefined) {
        return rendered;
      }
      const anchor = target.split(".")[0] ?? target;
      return owner === pkg
        ? `[${rendered}](#${anchor})`
        : `[${rendered}](/api/${owner.slug}#${anchor})`;
    },
  );
}

/** Writes `docs/api/<slug>.md` for every package and an index page. */
export async function writeApiDocs(
  root: string,
  entries: readonly ApiPackageEntry[] = API_PACKAGES,
): Promise<{ readonly packages: readonly ApiPackage[]; readonly missing: readonly string[] }> {
  const packages = extractApi(entries, { root });
  const out = path.join(root, "docs/api");
  await mkdir(out, { recursive: true });
  for (const pkg of packages) {
    await writeFile(
      path.join(out, `${pkg.slug}.md`),
      renderApiPage(pkg, packages, { repository: REPOSITORY }),
    );
  }
  const intro = await readFile(path.join(root, "docs/scripts/api-index.md"), "utf8");
  const list = packages
    .map((pkg) => `- [\`${pkg.name}\`](./${pkg.slug}): ${pkg.description}`)
    .join("\n");
  await writeFile(path.join(out, "index.md"), `${intro.trimEnd()}\n\n${list}\n`);
  const missing = packages.flatMap((pkg) =>
    undocumented(pkg).map((name) => `${pkg.name}: ${name}`),
  );
  return { packages, missing };
}

if (import.meta.main) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const { packages, missing } = await writeApiDocs(root);
  const count = packages.reduce((sum, pkg) => sum + pkg.exports.length, 0);
  console.log(`Wrote the API reference of ${packages.length} packages (${count} exports)`);
  if (missing.length > 0) {
    console.error(`Exports without a doc comment:\n  ${missing.join("\n  ")}`);
    process.exitCode = 1;
  }
}

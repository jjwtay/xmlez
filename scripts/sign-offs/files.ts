/** Decides by its files whether a pull request can change a published package. */

export interface ChangedFile {
  readonly filename: string;
  /** Where a file was that is moved. */
  readonly previous_filename?: string;
}

/** GitHub lists no more files of a pull request than this. */
const LISTED_FILES = 3000;

/** What cannot change a published package. Anything else can, also what is not known here. */
const UNPUBLISHED: readonly RegExp[] = [
  /^(?:AGENTS|README)\.md$/,
  /^(?:docs|\.github|\.agents|\.claude)\//,
  /^vitest\.[\w-]+\.ts$/,
  /^\.changeset\/[^/]+\.md$/,
  // Not all of `scripts/`: some of them run when a package is packed.
  /^scripts\/(?:sign-offs\.ts$|sign-offs\/|tests\/)/,
  /^packages\/[^/]+\/(?:README\.md$|tests\/)/,
];

/** Whether the projects have to sign off on a change of these files. */
export function needsSignOffs(files: readonly ChangedFile[]): boolean {
  if (files.length === 0 || files.length >= LISTED_FILES) {
    return true;
  }
  return files
    .flatMap(({ filename, previous_filename: previous }) => [filename, previous ?? filename])
    .some((path) => !UNPUBLISHED.some((pattern) => pattern.test(path)));
}

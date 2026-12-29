/** Reads what the projects that use xmlez answer on a pull request. */

/** The account that all of the projects post from. */
export const OWNER = "jjwtay";
export const PROJECTS = [
  "kml-ts",
  "gpx-ts",
  "gml-ts",
  "aixm-ts",
  "wms-ts",
  "wmts-ts",
  "avwx-ts",
  "wfs-ts",
  "cap-alerts-ts",
  "sld-ts",
  "shapefile-ts",
] as const;

export type Project = (typeof PROJECTS)[number];
export type Verdict = "Sign off" | "Object" | "Could not check";

export interface Comment {
  readonly author: string;
  readonly body: string;
  readonly url: string;
}

export interface Answer {
  readonly project: Project;
  readonly verdict: Verdict;
  readonly commit: string;
  readonly url: string;
}

const DECLARATION = /^\*\*Posted on behalf of ([\w-]+)\.\*\*$/;
const NOTICE = "_Automatic review: nobody read it before it was posted._";
const VERDICT = /^\*\*(Sign off|Object|Could not check)\*\* on commit ([0-9a-f]{40})\./;

/**
 * The answer that a comment gives, if any. It has to start with these lines, of which the
 * second is optional:
 *
 *     **Posted on behalf of kml-ts.**
 *     _Automatic review: nobody read it before it was posted._
 *     **Sign off** on commit <all 40 digits>.
 */
function answerOf({ author, body, url }: Comment): Answer | undefined {
  const [first, ...rest] = body.split(/\r?\n/).filter((line) => line.trim() !== "");
  const name = DECLARATION.exec(first ?? "")?.[1];
  const project = PROJECTS.find((candidate) => candidate === name);
  const [, verdict, commit] = VERDICT.exec((rest[0] === NOTICE ? rest[1] : rest[0]) ?? "") ?? [];
  if (author !== OWNER || project === undefined || commit === undefined) {
    return undefined;
  }
  return { project, verdict: verdict as Verdict, commit, url };
}

/** The answers of the projects, oldest first. */
export function answersOf(comments: readonly Comment[]): readonly Answer[] {
  return comments.map(answerOf).filter((answer) => answer !== undefined);
}

/** The last answer of a project on a commit. */
export function lastAnswerOf(
  answers: readonly Answer[],
  project: Project,
  commit: string,
): Answer | undefined {
  return answers.findLast((answer) => answer.project === project && answer.commit === commit);
}

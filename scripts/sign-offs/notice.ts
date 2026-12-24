/** Decides when the user has to look at a pull request: when all agree, or when it is stuck. */
import { type Answer, lastAnswerOf, OWNER, PROJECTS, type Project } from "./answers.ts";

/** An objection after this many versions is one that two rounds of fixes did not settle. */
const VERSIONS_WITH_OBJECTIONS = 3;
const PATIENCE_MS = 2 * 60 * 60 * 1000;

export interface Situation {
  readonly head: string;
  readonly answers: readonly Answer[];
  /** When the projects could start: CI had passed, and they were asked. */
  readonly startedAt: Date;
  readonly now: Date;
}

/** The mark by which a notice is found again, so that each is given once for a commit. */
export function markOf(kind: string, head: string): string {
  return `<!-- sign-offs: ${kind} ${head} -->`;
}

/** The comment for the user, if there is a reason for one. */
export function noticeOf(situation: Situation): { mark: string; body: string } | undefined {
  const { head, answers, startedAt, now } = situation;
  const withVerdict = (verdict: Answer["verdict"] | undefined): readonly Project[] =>
    PROJECTS.filter((project) => lastAnswerOf(answers, project, head)?.verdict === verdict);
  const notice = (kind: string, text: string): { mark: string; body: string } => {
    const mark = markOf(kind, head);
    return { mark, body: `@${OWNER} ${text}\n\nCommit ${head}.\n\n${mark}` };
  };

  if (withVerdict("Sign off").length === PROJECTS.length) {
    return notice("ready", `${PROJECTS.join(", ")} have all signed off: ready for your review.`);
  }
  const unchecked = withVerdict("Could not check");
  if (unchecked.length > 0) {
    return notice("unchecked", `This is stuck: ${unchecked.join(", ")} could not check it.`);
  }
  const objecting = withVerdict("Object");
  const versions = new Set(
    answers.filter(({ verdict }) => verdict === "Object").map(({ commit }) => commit),
  );
  if (objecting.length > 0 && versions.size >= VERSIONS_WITH_OBJECTIONS) {
    const text = `This is stuck: ${objecting.join(", ")} still object after two rounds of fixes.`;
    return notice("objection", text);
  }
  const silent = withVerdict(undefined);
  if (silent.length > 0 && now.getTime() - startedAt.getTime() >= PATIENCE_MS) {
    return notice("silent", `This is stuck: no answer from ${silent.join(", ")} for two hours.`);
  }
  return undefined;
}

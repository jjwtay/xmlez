/** Sets the checks of the open pull requests, and tells the user when one needs them. */
import {
  type Answer,
  answersOf,
  type Comment,
  lastAnswerOf,
  PROJECTS,
  type Project,
  type Verdict,
} from "./answers.ts";
import { type ChangedFile, needsSignOffs } from "./files.ts";
import { readAll, type Request } from "./github.ts";
import { noticeOf } from "./notice.ts";

/** On the pull requests for which the projects were asked. */
const LABEL = "needs-sign-offs";
const BOT = "github-actions[bot]";
/** The job of `ci.yml`. */
const CI_CHECK = "check";

interface PullRequest {
  readonly number: number;
  readonly draft: boolean;
  readonly labels: readonly { readonly name: string }[];
  readonly head: { readonly sha: string };
  readonly base: { readonly ref: string; readonly repo: { readonly default_branch: string } };
}

interface IssueComment {
  readonly user: { readonly login: string } | null;
  readonly body: string | null;
  readonly html_url: string;
}

interface IssueEvent {
  readonly event: string;
  readonly label?: { readonly name: string };
  readonly created_at: string;
}

interface CheckRun {
  readonly name: string;
  readonly app: { readonly slug: string } | null;
  readonly conclusion: string | null;
  readonly completed_at: string | null;
}

interface Status {
  readonly context: string;
  readonly state: string;
  readonly description: string | null;
}

const STATES: Readonly<Record<Verdict, { state: string; description: string }>> = {
  "Sign off": { state: "success", description: "Signed off on this commit" },
  Object: { state: "failure", description: "Objects to this commit" },
  "Could not check": { state: "error", description: "Could not check this commit" },
};
const WAITING = { state: "pending", description: "No answer on this commit yet" };
const NOT_NEEDED = { state: "success", description: "Not needed: no published package changes" };

async function setStatus(
  request: Request,
  head: string,
  project: Project,
  answer: Answer | undefined,
  withoutAnswer: typeof WAITING,
  present: readonly Status[],
): Promise<void> {
  const context = `sign-off/${project}`;
  const { state, description } = answer === undefined ? withoutAnswer : STATES[answer.verdict];
  const now = present.find((status) => status.context === context);
  if (now?.state === state && now.description === description) {
    return;
  }
  const target = answer === undefined ? {} : { target_url: answer.url };
  await request("POST", `statuses/${head}`, { context, state, description, ...target });
}

/** When CI passed on a commit, if it did. */
async function ciPassedAt(request: Request, head: string): Promise<string | undefined> {
  const path = `commits/${head}/check-runs?check_name=${CI_CHECK}&filter=latest`;
  const { check_runs: runs } = (await request("GET", path)) as { check_runs: readonly CheckRun[] };
  const own = runs.filter(({ name, app }) => name === CI_CHECK && app?.slug === "github-actions");
  return own.every(({ conclusion }) => conclusion === "success")
    ? own
        .map((run) => run.completed_at ?? "")
        .toSorted()
        .at(-1)
    : undefined;
}

/** When the projects were asked last. */
async function askedAt(request: Request, number: number): Promise<string | undefined> {
  const events = await readAll<IssueEvent>(request, `issues/${number}/events`);
  return events.findLast(({ event, label }) => event === "labeled" && label?.name === LABEL)
    ?.created_at;
}

/**
 * Whether the projects have to answer. Not when no published package changes, unless they were
 * asked. A status belongs to a commit, which another pull request can have too, with more
 * changes: so this is only for those that go into the default branch.
 */
async function isAnswerNeeded(request: Request, pull: PullRequest): Promise<boolean> {
  const { number, labels, base } = pull;
  if (labels.some(({ name }) => name === LABEL) || base.ref !== base.repo.default_branch) {
    return true;
  }
  return needsSignOffs(await readAll<ChangedFile>(request, `pulls/${number}/files`));
}

async function review(request: Request, pull: PullRequest, now: Date): Promise<void> {
  const { number, draft, labels } = pull;
  const head = pull.head.sha;
  const comments: readonly Comment[] = (
    await readAll<IssueComment>(request, `issues/${number}/comments`)
  ).map(({ user, body, html_url: url }) => ({ author: user?.login ?? "", body: body ?? "", url }));
  const answers = answersOf(comments);

  const { statuses } = (await request("GET", `commits/${head}/status?per_page=100`)) as {
    statuses: readonly Status[];
  };
  const withoutAnswer = (await isAnswerNeeded(request, pull)) ? WAITING : NOT_NEEDED;
  for (const project of PROJECTS) {
    const answer = lastAnswerOf(answers, project, head);
    await setStatus(request, head, project, answer, withoutAnswer, statuses);
  }

  if (draft || !labels.some(({ name }) => name === LABEL)) {
    return;
  }
  const passed = await ciPassedAt(request, head);
  const asked = await askedAt(request, number);
  if (passed === undefined || asked === undefined) {
    return;
  }
  const startedAt = new Date(Math.max(Date.parse(passed), Date.parse(asked)));
  const notice = noticeOf({ head, answers, startedAt, now });
  // Only marks of our own count, so that nobody else can prevent a notice.
  const isGiven = comments.some(
    ({ author, body }) => author === BOT && notice !== undefined && body.includes(notice.mark),
  );
  if (notice !== undefined && !isGiven) {
    await request("POST", `issues/${number}/comments`, { body: notice.body });
  }
}

/** Looks at every open pull request, so that a run that was missed does not matter. */
export async function reviewAll(request: Request, now: Date): Promise<void> {
  const errors: unknown[] = [];
  for (const pull of await readAll<PullRequest>(request, "pulls?state=open")) {
    try {
      await review(request, pull, now);
    } catch (error) {
      errors.push(new Error(`#${pull.number}`, { cause: error }));
    }
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, "Some pull requests could not be reviewed");
  }
}

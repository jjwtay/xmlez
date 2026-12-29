/**
 * Shows where the issues and pull requests of xmlez stand. Changes nothing on GitHub.
 *
 *     node board.mjs              every open issue and pull request, and what is new
 *     node board.mjs show 59 61   the text, how it changed since the answers, and the new comments
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

const OWNER = "jjwtay";
const REPOSITORY = "xmlez";
const PROJECTS = [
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
];

const COMMON = `
  number title url body createdAt updatedAt lastEditedAt
  labels(first: 100) { nodes { name } }
  comments(last: 100) { totalCount nodes { author { login } createdAt body url } }`;
const ISSUE = `${COMMON} state userContentEdits(first: 100) { nodes { editedAt diff } }`;
const PULL_REQUEST = `${COMMON} state isDraft headRefOid mergeable
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
    ... on CheckRun { name status conclusion }
    ... on StatusContext { context state description }
  } } } } } }`;

function query(selection) {
  const text = `{ repository(owner: "${OWNER}", name: "${REPOSITORY}") { ${selection} } }`;
  const output = execFileSync("gh", ["api", "graphql", "-f", `query=${text}`], {
    encoding: "utf8",
    maxBuffer: 2 ** 26,
  });
  return JSON.parse(output).data.repository;
}

/** The project that a text says it is from. All of them post from one account. */
function authorOf({ body, author }) {
  if (author !== undefined && author?.login !== OWNER) {
    return `${author?.login ?? "a deleted account"} (not one of the projects)`;
  }
  return /^\s*\*\*Posted on behalf of ([\w-]+)\.?\*\*/i.exec(body)?.[1] ?? "unknown";
}

/** What a comment answers, if anything. A recommendation is not a sign-off. */
function verdictOf({ body }) {
  // Only the first lines: further down, a comment can quote the answers of others.
  const lines = body.split(/\r?\n/).filter((line) => line.trim() !== "");
  const start = lines.slice(1, 3).join("\n");
  const pattern =
    /^\*\*(Waits for the user|sign off with changes|sign off|reject|object|could not check)\b/im;
  const verdict = pattern.exec(start)?.[1]?.toLowerCase();
  return verdict === "waits for the user" ? "recommends, waits for the user" : verdict;
}

/** The last answer of each project on an issue, and whether it is for the current text. */
function answersOf(issue) {
  return PROJECTS.map((project) => {
    const comment = issue.comments.nodes.findLast(
      (entry) => authorOf(entry) === project && verdictOf(entry) !== undefined,
    );
    if (comment === undefined) {
      const verdict = authorOf(issue) === project ? "wrote it" : "no answer";
      return { project, verdict, isCurrent: true };
    }
    const isCurrent = (issue.lastEditedAt ?? "") <= comment.createdAt;
    return { project, verdict: verdictOf(comment), at: comment.createdAt, isCurrent };
  });
}

/** What was written after the last comment of xmlez. */
function newComments({ comments }) {
  const last = comments.nodes.findLastIndex((comment) => authorOf(comment) === "xmlez");
  return comments.nodes.slice(last + 1);
}

function describe({ project, verdict, isCurrent }) {
  return `${project}: ${verdict}${isCurrent ? "" : " (the text changed after it)"}`;
}

function summaryOf(entry) {
  const labels = entry.labels.nodes.map(({ name }) => name).join(", ");
  const fresh = newComments(entry).map(authorOf);
  return [
    `  updated ${entry.updatedAt}, text edited ${entry.lastEditedAt ?? "never"}`,
    ...(labels === "" ? [] : [`  labels: ${labels}`]),
    ...(fresh.length === 0 ? [] : [`  after the last comment of xmlez: ${fresh.join(", ")}`]),
    ...(entry.comments.totalCount > entry.comments.nodes.length
      ? ["  ONLY THE LAST 100 COMMENTS ARE COUNTED"]
      : []),
  ];
}

function isDone({ verdict, isCurrent }) {
  return isCurrent && (verdict === "sign off" || verdict === "wrote it");
}

function describeIssue(issue) {
  const answers = answersOf(issue);
  const open = answers.filter((answer) => !isDone(answer)).map(({ project }) => project);
  return [
    `#${issue.number} ${issue.title} (${issue.state})`,
    open.length === 0 ? "  SIGNED OFF BY ALL" : `  not signed off: ${open.join(", ")}`,
    `  ${answers.map(describe).join("; ")}`,
    ...summaryOf(issue),
  ].join("\n");
}

function describePullRequest(entry) {
  const checks = entry.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [];
  const lines = checks.map(({ name, status, conclusion, context, state, description }) =>
    context === undefined
      ? `  ${name}: ${(conclusion || status).toLowerCase()}`
      : `  ${context}: ${state.toLowerCase()}${description ? `, ${description}` : ""}`,
  );
  return [
    `PR #${entry.number} ${entry.title} (${entry.state}${entry.isDraft ? ", draft" : ""}, ${entry.mergeable.toLowerCase()})`,
    `  last commit ${entry.headRefOid.slice(0, 7)}`,
    ...(lines.length === 0 ? ["  no checks"] : lines),
    ...summaryOf(entry),
  ].join("\n");
}

/** The changes from `before` to `after`, as `git diff` writes them. */
function difference(before, after) {
  const directory = mkdtempSync(path.join(tmpdir(), "xmlez-issues-"));
  try {
    writeFileSync(path.join(directory, "answered"), `${before}\n`);
    writeFileSync(path.join(directory, "now"), `${after}\n`);
    const args = ["diff", "--no-index", "--unified=2", "answered", "now"];
    return execFileSync("git", args, { cwd: directory, encoding: "utf8" });
  } catch (error) {
    // git exits with 1 when the files differ.
    if (error.status !== 1) {
      throw error;
    }
    return error.stdout;
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** The text at a time. GitHub keeps the whole text of each version. */
function textAt({ userContentEdits }, time) {
  return userContentEdits.nodes
    .filter(({ editedAt, diff }) => editedAt <= time && diff !== null)
    .toSorted((a, b) => a.editedAt.localeCompare(b.editedAt))
    .at(-1)?.diff;
}

function show(number) {
  const { issueOrPullRequest: entry } = query(
    `issueOrPullRequest(number: ${number}) { ... on Issue { ${ISSUE} } ... on PullRequest { ${PULL_REQUEST} } }`,
  );
  const isIssue = entry.headRefOid === undefined;
  console.log(`######## ${isIssue ? describeIssue(entry) : describePullRequest(entry)}`);
  console.log(`  ${entry.url}\n\n---- Text\n${entry.body}`);
  const outdated = isIssue ? answersOf(entry).filter(({ isCurrent }) => !isCurrent) : [];
  const versions = Map.groupBy(outdated, ({ at }) => textAt(entry, at));
  for (const [text, answers] of versions) {
    const names = answers.map(({ project }) => project).join(", ");
    const changes = text === undefined ? "(unknown)" : difference(text, entry.body);
    console.log(`\n---- Changes of the text since the answer of ${names}\n${changes}`);
  }
  for (const comment of newComments(entry)) {
    console.log(
      `\n---- ${authorOf(comment)}, ${comment.createdAt} ${comment.url}\n${comment.body}`,
    );
  }
}

function list() {
  const { issues, pullRequests, closed, releases } = query(`
    issues(first: 100, states: OPEN, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${ISSUE} } }
    pullRequests(first: 50, states: OPEN, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${PULL_REQUEST} } }
    closed: issues(first: 5, states: CLOSED, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { number title closedAt } }
    releases(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { tagName createdAt } }`);
  console.log(pullRequests.nodes.map(describePullRequest).join("\n\n"));
  console.log(`\n${issues.nodes.map(describeIssue).join("\n\n")}`);
  console.log("\nClosed issues with the last activity:");
  for (const { number, title, closedAt } of closed.nodes) {
    console.log(`  #${number} ${title} (closed ${closedAt})`);
  }
  for (const { tagName, createdAt } of releases.nodes) {
    console.log(`Last release: ${tagName}, ${createdAt}`);
  }
}

const [command, ...numbers] = process.argv.slice(2);
if (command === undefined) {
  list();
} else if (command === "show" && numbers.length > 0 && numbers.every((n) => /^\d+$/.test(n))) {
  numbers.forEach(show);
} else {
  throw new Error("Usage: board.mjs [show <number>...]");
}

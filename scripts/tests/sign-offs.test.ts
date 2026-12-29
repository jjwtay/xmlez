import { describe, expect, it } from "vitest";

import type { Request } from "../sign-offs/github.ts";
import { PROJECTS } from "../sign-offs/answers.ts";
import { reviewAll } from "../sign-offs/review.ts";

const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const OLDER = "c".repeat(40);
const NOW = new Date("2026-12-24T12:00:00Z");
const RECENT = "2026-12-24T11:30:00Z";
const LONG_AGO = "2026-12-24T08:00:00Z";

interface Fake {
  readonly comments: { user: { login: string }; body: string; html_url: string }[];
  readonly statuses: Map<string, { state: string; description: string }>;
  readonly request: Request;
  writes: number;
}

interface Options {
  readonly isAsked?: boolean;
  readonly askedAt?: string;
  readonly isDraft?: boolean;
  readonly ci?: "success" | "failure" | "running";
  readonly ciAt?: string;
  /** The changed files: a change to a published package when left out. */
  readonly files?: readonly { filename: string; previous_filename?: string }[];
  /** The branch that it goes into. */
  readonly base?: string;
}

/** One open pull request, held in memory. */
function fakeOf(options: Options = {}): Fake {
  const { isAsked = true, askedAt = RECENT, isDraft = false, ci = "success" } = options;
  const comments: Fake["comments"] = [];
  const statuses: Fake["statuses"] = new Map();
  const check = {
    name: "check",
    app: { slug: "github-actions" },
    status: ci === "running" ? "in_progress" : "completed",
    conclusion: ci === "running" ? null : ci,
    completed_at: ci === "running" ? null : (options.ciAt ?? RECENT),
  };
  const labels = isAsked ? [{ name: "needs-sign-offs" }] : [];
  const routes: Record<string, () => unknown> = {
    "pulls?state=open": () => [
      {
        number: 7,
        draft: isDraft,
        labels,
        head: { sha: HEAD },
        base: { ref: options.base ?? "main", repo: { default_branch: "main" } },
      },
    ],
    "pulls/7/files": () => options.files ?? [{ filename: "packages/xsd/src/index.ts" }],
    "issues/7/comments": () => comments,
    "issues/7/events": () =>
      isAsked
        ? [{ event: "labeled", label: { name: "needs-sign-offs" }, created_at: askedAt }]
        : [],
    [`commits/${HEAD}/check-runs`]: () => ({ check_runs: [check] }),
    [`commits/${HEAD}/status`]: () => ({
      statuses: [...statuses].map(([context, status]) => ({ context, ...status })),
    }),
  };
  const fake: Fake = {
    comments,
    statuses,
    writes: 0,
    request: async (method, path, body) => {
      if (method === "POST") {
        fake.writes += 1;
        const sent = body as Record<string, string>;
        if (path === "issues/7/comments") {
          say(fake, sent["body"] ?? "", "github-actions[bot]");
        } else if (path === `statuses/${HEAD}`) {
          statuses.set(sent["context"] ?? "", {
            state: sent["state"] ?? "",
            description: sent["description"] ?? "",
          });
        } else {
          throw new Error(`unexpected POST ${path}`);
        }
        return {};
      }
      const url = new URL(path, "https://example.test/");
      const route = Object.keys(routes).find((key) => path.startsWith(key));
      if (route === undefined) {
        throw new Error(`unexpected GET ${path}`);
      }
      const page = Number(url.searchParams.get("page") ?? "1");
      const found = routes[route]?.();
      return Array.isArray(found) ? found.slice((page - 1) * 100, page * 100) : found;
    },
  };
  return fake;
}

function say(fake: Fake, body: string, login = "jjwtay"): void {
  fake.comments.push({ user: { login }, body, html_url: `https://c/${fake.comments.length}` });
}

function answer(project: string, verdict = "Sign off", commit = HEAD): string {
  return `**Posted on behalf of ${project}.**\n\n_Automatic review: nobody read it before it was posted._\n\n**${verdict}** on commit ${commit}.\n\nDetails.`;
}

function states(fake: Fake): Record<string, string> {
  return Object.fromEntries([...fake.statuses].map(([context, { state }]) => [context, state]));
}

function notices(fake: Fake): string[] {
  return fake.comments
    .filter(({ user }) => user.login === "github-actions[bot]")
    .map(({ body }) => body);
}

describe("the checks", () => {
  it("wait for every project at first", async () => {
    const fake = fakeOf();
    await reviewAll(fake.request, NOW);
    expect(states(fake)).toEqual({
      "sign-off/kml-ts": "pending",
      "sign-off/gpx-ts": "pending",
      "sign-off/gml-ts": "pending",
      "sign-off/aixm-ts": "pending",
      "sign-off/wms-ts": "pending",
      "sign-off/wmts-ts": "pending",
      "sign-off/avwx-ts": "pending",
      "sign-off/wfs-ts": "pending",
      "sign-off/cap-alerts-ts": "pending",
      "sign-off/sld-ts": "pending",
      "sign-off/shapefile-ts": "pending",
    });
    expect(notices(fake)).toEqual([]);
  });

  it("are set for pull requests that did not ask for sign-offs yet", async () => {
    const fake = fakeOf({ isAsked: false });
    await reviewAll(fake.request, NOW);
    expect(states(fake)["sign-off/kml-ts"]).toBe("pending");
  });

  it.each([
    ["Sign off", "success"],
    ["Object", "failure"],
    ["Could not check", "error"],
  ])("say what a project answered: %s", async (verdict, state) => {
    const fake = fakeOf();
    say(fake, answer("gml-ts", verdict));
    await reviewAll(fake.request, NOW);
    expect(states(fake)).toMatchObject({
      "sign-off/gml-ts": state,
      "sign-off/kml-ts": "pending",
    });
  });

  it("go by the last answer of a project", async () => {
    const fake = fakeOf();
    say(fake, answer("kml-ts"));
    say(fake, answer("kml-ts", "Object"));
    await reviewAll(fake.request, NOW);
    expect(states(fake)["sign-off/kml-ts"]).toBe("failure");
  });

  it("do not count a sign-off on an earlier commit", async () => {
    const fake = fakeOf();
    say(fake, answer("kml-ts", "Sign off", OLD));
    await reviewAll(fake.request, NOW);
    expect(states(fake)["sign-off/kml-ts"]).toBe("pending");
  });

  it("read answers beyond the first page of comments", async () => {
    const fake = fakeOf();
    for (let index = 0; index < 100; index += 1) {
      say(fake, "chat");
    }
    say(fake, answer("kml-ts"));
    await reviewAll(fake.request, NOW);
    expect(states(fake)["sign-off/kml-ts"]).toBe("success");
  });

  it.each([
    ["somebody else", answer("kml-ts"), "stranger"],
    ["a project that is not asked", answer("other-ts"), "jjwtay"],
    ["a short commit", answer("kml-ts", "Sign off", HEAD.slice(0, 7)), "jjwtay"],
    ["another verdict", answer("kml-ts", "Sign off with changes"), "jjwtay"],
    ["a quoted answer", `> ${answer("kml-ts").replaceAll("\n", "\n> ")}`, "jjwtay"],
    ["an answer below other text", `Hello\n\n${answer("kml-ts")}`, "jjwtay"],
    [
      "a verdict further down",
      `**Posted on behalf of kml-ts.**\n\nWe do not agree.\n\nLater maybe:\n\n**Sign off** on commit ${HEAD}.`,
      "jjwtay",
    ],
  ])("ignore %s", async (_name, body, login) => {
    const fake = fakeOf();
    say(fake, body, login);
    await reviewAll(fake.request, NOW);
    expect(new Set(Object.values(states(fake)))).toEqual(new Set(["pending"]));
  });

  it("are written only when they change", async () => {
    const fake = fakeOf();
    await reviewAll(fake.request, NOW);
    const { writes } = fake;
    await reviewAll(fake.request, NOW);
    expect(fake.writes).toBe(writes);
  });
});

/** The state that all of the checks get when nobody was asked. */
const stateFor = async (options: Options): Promise<unknown> => {
  const fake = fakeOf({ isAsked: false, ...options });
  await reviewAll(fake.request, NOW);
  expect(notices(fake)).toEqual([]);
  const found = new Set(Object.values(states(fake)));
  expect(fake.statuses.size).toBe(PROJECTS.length);
  expect(found.size).toBe(1);
  return [...found][0];
};

describe("a pull request that nobody was asked about", () => {
  it.each([
    "AGENTS.md",
    "README.md",
    "docs/guide/start.md",
    ".github/workflows/ci.yml",
    ".changeset/some-change.md",
    ".agents/skills/issues/SKILL.md",
    ".claude/skills/issues",
    "vitest.config.ts",
    "scripts/sign-offs.ts",
    "scripts/sign-offs/review.ts",
    "scripts/tests/sign-offs.test.ts",
    "packages/xsd/README.md",
    "packages/xsd/tests/resolve.test.ts",
    "packages/xsd-codegen/tests/fixtures/schemas/a.xsd",
  ])("needs no sign-offs for %s", async (filename) => {
    expect(await stateFor({ files: [{ filename }] })).toBe("success");
  });

  it.each([
    "packages/xsd/src/index.ts",
    "packages/xsd/src/tests/index.ts",
    "packages/xsd/package.json",
    "packages/xsd/tsconfig.build.json",
    "packages/new/index.js",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.base.json",
    "scripts/source-condition.ts",
    "something-new.json",
  ])("needs them for %s", async (filename) => {
    expect(await stateFor({ files: [{ filename: "README.md" }, { filename }] })).toBe("pending");
  });

  it("needs them when a file is moved out of a package", async () => {
    const moved = { filename: "docs/old.ts", previous_filename: "packages/xsd/src/old.ts" };
    expect(await stateFor({ files: [moved] })).toBe("pending");
  });

  it("needs them for a file beyond the first page", async () => {
    const docs = Array.from({ length: 100 }, (_, index) => ({ filename: `docs/${index}.md` }));
    const files = [...docs, { filename: "packages/xsd/src/index.ts" }];
    expect(await stateFor({ files })).toBe("pending");
  });

  it("needs them when GitHub does not list all of its files, or none", async () => {
    const docs = Array.from({ length: 3000 }, (_, index) => ({ filename: `docs/${index}.md` }));
    expect(await stateFor({ files: docs })).toBe("pending");
    expect(await stateFor({ files: [] })).toBe("pending");
  });

  it("needs them when it does not go into the main branch", async () => {
    // Another pull request can have the same commit, and more changes.
    expect(await stateFor({ files: [{ filename: "README.md" }], base: "other" })).toBe("pending");
  });

  it("says why it needs none", async () => {
    const fake = fakeOf({ isAsked: false, files: [{ filename: "README.md" }] });
    await reviewAll(fake.request, NOW);
    expect(fake.statuses.get("sign-off/kml-ts")?.description).toBe(
      "Not needed: no published package changes",
    );
  });

  it("still shows an answer that a project gave", async () => {
    const fake = fakeOf({ isAsked: false, files: [{ filename: "README.md" }] });
    say(fake, answer("kml-ts", "Object"));
    await reviewAll(fake.request, NOW);
    expect(states(fake)).toMatchObject({
      "sign-off/kml-ts": "failure",
      "sign-off/gpx-ts": "success",
    });
  });

  it("waits for everybody once they are asked", async () => {
    const fake = fakeOf({ files: [{ filename: "README.md" }] });
    await reviewAll(fake.request, NOW);
    expect(new Set(Object.values(states(fake)))).toEqual(new Set(["pending"]));
  });
});

describe("the notice for the user", () => {
  it("comes once, when all have signed off", async () => {
    const fake = fakeOf();
    for (const project of PROJECTS.slice(1)) {
      say(fake, answer(project));
    }
    await reviewAll(fake.request, NOW);
    expect(notices(fake)).toEqual([]);
    say(fake, answer(PROJECTS[0]));
    await reviewAll(fake.request, NOW);
    await reviewAll(fake.request, NOW);
    expect(notices(fake)).toHaveLength(1);
    expect(notices(fake)[0]).toMatch(/^@jjwtay .*ready for your review/);
  });

  it.each([
    ["CI fails", { ci: "failure" }],
    ["CI runs", { ci: "running" }],
    ["it is a draft", { isDraft: true }],
    ["nobody was asked", { isAsked: false }],
  ] as const)("does not come while %s", async (_name, options) => {
    const fake = fakeOf(options);
    for (const project of PROJECTS) {
      say(fake, answer(project));
    }
    await reviewAll(fake.request, NOW);
    expect(notices(fake)).toEqual([]);
  });

  it("does not come for a first objection, or a second one", async () => {
    const fake = fakeOf();
    say(fake, answer("kml-ts", "Object", OLD));
    say(fake, answer("kml-ts", "Object"));
    await reviewAll(fake.request, NOW);
    expect(notices(fake)).toEqual([]);
  });

  it("comes when there is still an objection after two rounds of fixes", async () => {
    const fake = fakeOf();
    say(fake, answer("kml-ts", "Object", OLDER));
    say(fake, answer("gpx-ts", "Object", OLD));
    say(fake, answer("kml-ts", "Object"));
    await reviewAll(fake.request, NOW);
    await reviewAll(fake.request, NOW);
    expect(notices(fake)).toHaveLength(1);
    expect(notices(fake)[0]).toMatch(/stuck.*kml-ts/s);
  });

  it("comes when a project could not check", async () => {
    const fake = fakeOf();
    say(fake, answer("gpx-ts", "Could not check"));
    await reviewAll(fake.request, NOW);
    expect(notices(fake)[0]).toMatch(/stuck.*gpx-ts/s);
  });

  it("comes when a project does not answer for two hours", async () => {
    const fake = fakeOf({ askedAt: LONG_AGO, ciAt: LONG_AGO });
    say(fake, answer("kml-ts"));
    await reviewAll(fake.request, NOW);
    expect(notices(fake)[0]).toMatch(
      /stuck.*gpx-ts, gml-ts, aixm-ts, wms-ts, wmts-ts, avwx-ts, wfs-ts, cap-alerts-ts, sld-ts, shapefile-ts/s,
    );
  });

  it.each([
    ["CI passed", { askedAt: LONG_AGO, ciAt: RECENT }],
    ["they were asked", { askedAt: RECENT, ciAt: LONG_AGO }],
  ])("gives the projects two hours after %s", async (_name, options) => {
    const fake = fakeOf(options);
    await reviewAll(fake.request, NOW);
    expect(notices(fake)).toEqual([]);
  });

  it("still comes when somebody else copies the mark of an earlier notice", async () => {
    const fake = fakeOf();
    say(fake, `<!-- sign-offs: ready ${HEAD} -->`, "stranger");
    for (const project of PROJECTS) {
      say(fake, answer(project));
    }
    await reviewAll(fake.request, NOW);
    expect(notices(fake)).toHaveLength(1);
  });
});

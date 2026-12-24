/**
 * Run by `.github/workflows/sign-offs.yml`. The projects that use xmlez answer a pull request
 * with a comment. This sets a check for each, `sign-off/<project>`, on the last commit.
 */
import process from "node:process";

import { requestFor } from "./sign-offs/github.ts";
import { reviewAll } from "./sign-offs/review.ts";

const { GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
if (GITHUB_REPOSITORY === undefined || GITHUB_TOKEN === undefined) {
  throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN have to be set");
}
await reviewAll(requestFor(GITHUB_REPOSITORY, GITHUB_TOKEN), new Date());

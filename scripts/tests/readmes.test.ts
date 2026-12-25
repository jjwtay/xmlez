/** What the READMEs and the documentation have to have, and cannot have. */

import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { PROJECTS } from "../sign-offs/answers.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const read = (file: string): string => readFileSync(ROOT + file, "utf8");

/**
 * npm sends the README of a package as plain text when it is published. The web
 * filter in front of npm takes an entity with the location of a file for an attack
 * on XML parsers, and answers `403 Forbidden` without a reason.
 */
const BLOCKED = /<!ENTITY\s+(?:%\s+)?\S+\s+SYSTEM/gi;

/** Each declaration in `text` that npm blocks, with its line. */
function blockedIn(text: string): readonly string[] {
  return [...text.matchAll(BLOCKED)].map(
    ({ 0: found, index }) => `line ${text.slice(0, index).split("\n").length}: ${found}`,
  );
}

describe("a README that npm refuses", () => {
  // Each was sent to npm on 2026-12-25, without a login: 403 for these, and 404 for those below.
  it.each([
    `<!ENTITY a SYSTEM "a.xml">`,
    `<!ENTITY % a SYSTEM "a.mod">`,
    `<!entity a system 'a.xml'>`,
    `<!ENTITY a\n  SYSTEM "a.xml">`,
  ])("is found by %j", (declaration) => {
    expect(blockedIn(`# Title\n\n${declaration}`)).toEqual([expect.stringMatching(/^line 3: /)]);
  });

  it.each([
    `<!ENTITY a "b">`,
    `<!ENTITY % a PUBLIC "-//A//B" "a.mod">`,
    `<!DOCTYPE a SYSTEM "a.dtd">`,
    `<!NOTATION a SYSTEM "a">`,
  ])("is not one with %j", (declaration) => {
    expect(blockedIn(declaration)).toEqual([]);
  });
});

const PACKAGE_READMES = globSync("packages/*/README.md", { cwd: ROOT });

it("finds the README of every package", () => {
  expect(PACKAGE_READMES).toHaveLength(globSync("packages/*/package.json", { cwd: ROOT }).length);
});

it.each(PACKAGE_READMES)("%s can be published on npm", (file) => {
  expect(blockedIn(read(file))).toEqual([]);
});

describe.each(["README.md", "docs/index.md", "docs/guide/introduction.md"])("%s", (file) => {
  it.each(PROJECTS)("names %s as a library that uses xmlez", (project) => {
    expect(read(file)).toContain(`[${project}](https://jjwtay.github.io/${project}/)`);
  });
});

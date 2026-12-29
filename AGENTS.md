# AGENTS.md

## Project Overview

xmlez is an npm workspaces monorepo of TypeScript packages for typed XML, where annotated TypeScript types are the single source of truth. Each package under `packages/*` has one job, and they are published under the `@xmlez` scope:

| Package                          | Purpose                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------- |
| `@xmlez/adapter`                 | The `XmlAdapter` interface, the neutral XML tree and the adapter conformance cases          |
| `@xmlez/adapter-fast-xml-parser` | Adapter backed by fast-xml-parser                                                           |
| `@xmlez/adapter-domparser`       | Adapter backed by `DOMParser`                                                               |
| `@xmlez/adapter-sax`             | Adapter backed by `sax`                                                                     |
| `@xmlez/xml-docs`                | Generates typed XML parsers and builders from `@xml*` JSDoc annotations (CLI and API)       |
| `@xmlez/xsd`                     | XML Schema 1.0 and 1.1 documents as typed objects, and schemas written from annotated types |
| `@xmlez/xsd-codegen`             | Generates annotated TypeScript declarations from XML Schema (CLI and API)                   |
| `@xmlez/dtd`                     | Converts a DTD to XML Schema, for `@xmlez/xsd-codegen` (CLI and API)                        |

Dependencies point one way: the adapters depend on `@xmlez/adapter`; `@xmlez/xml-docs` generates code against it; `@xmlez/xsd` is built with `@xmlez/xml-docs`; `@xmlez/xsd-codegen` builds on `@xmlez/xsd`; `@xmlez/dtd` depends on none of them. There is no umbrella or core package.

## Tech Stack & Tooling

- **Language:** TypeScript (strict mode enabled)
- **Linter:** `oxlint`
- **Formatter:** `oxfmt`
- **Test Runner:** Vitest (with type-level tests via `expectTypeOf`)
- **Bundler / Compiler:** `tsc` (per-package `tsconfig.build.json`)

## Repository Structure

```text
├── packages/
│   └── <package-name>/       # One package per job (see the table above)
│       ├── src/
│       │   ├── index.ts      # Public API entry point (re-exports only)
│       │   ├── internal/     # Internal modules, helpers, and core logic
│       │   │   ├── <feature>.ts  # A feature's entry point, such as generate.ts
│       │   │   └── <feature>/    # The small modules the feature is made of
│       │   └── types.ts      # Shared public TypeScript types and interfaces
│       ├── tests/            # Unit and integration tests mirroring src/
│       ├── README.md         # Also the package's page on the documentation site
│       ├── package.json
│       ├── tsconfig.json
│       └── tsconfig.build.json
├── .changeset/               # Pending release notes (changesets) and their configuration
├── .github/workflows/        # ci.yml (runs `npm run check`), docs.yml (deploys the site) and sign-offs.yml
├── scripts/                  # Repository scripts, such as the prepack/postpack manifest step, and their tests
├── docs/                     # Documentation site (VitePress), deployed to GitHub Pages
├── package.json              # Root workspace configuration & shared devDependencies
├── tsconfig.base.json        # Shared TypeScript compiler settings
├── vitest.config.ts          # Test configuration
├── vitest.global-setup.ts    # Removes the projects tests write under packages/*/tests/.tmp
└── AGENTS.md
```

- **All Packages in `packages/*`:** Every workspace package must reside inside `packages/*`. Do not place source packages at the repository root.
- **Cohesive Packages:** Add a feature to the package whose job it belongs to. Do not create a new package, or an umbrella package that only re-exports others, unless explicitly requested. A new package must be added to the root `tsconfig.build.json`, the root `README.md` table, the table above and `API_PACKAGES` in `docs/scripts/api.ts`.
- **Public Entry Points:** Re-export all public APIs explicitly from each package's `src/index.ts` and avoid deep relative imports across package boundaries.
- **Small Modules:** Prefer many small files in which each module does one thing, or a few closely related things, and starts with a one-line comment saying what. When a feature outgrows one file (a few hundred lines), give it a folder under `internal/` and keep `internal/<feature>.ts` as its entry point. Shared state for one run lives in the folder's `state.ts` and is passed as the first argument (`state`) to plain functions, rather than growing a class.
- **Layered Modules:** Within a feature folder, modules import only from modules below them. Where recursion needs a lower module to call a higher one (a content model refers to a type, which has a content model), the call goes through a function held by the state, set where the state is created, and never through an import.
- **No Circular Dependencies:** Prevent circular imports both within a package's `src/` and between packages in `packages/*`.

## Issue Workflow: Sign-Off from the Consumers

These projects have xmlez at their core, and review changes through GitHub issues:

- [`kml-ts`](https://github.com/jjwtay/kml-ts)
- [`gpx-ts`](https://github.com/jjwtay/gpx-ts)
- [`gml-ts`](https://github.com/jjwtay/gml-ts)
- [`aixm-ts`](https://github.com/jjwtay/aixm-ts)
- [`wms-ts`](https://github.com/jjwtay/wms-ts)
- [`wmts-ts`](https://github.com/jjwtay/wmts-ts)
- [`avwx-ts`](https://github.com/jjwtay/avwx-ts)
- [`wfs-ts`](https://github.com/jjwtay/wfs-ts)
- [`cap-alerts-ts`](https://github.com/jjwtay/cap-alerts-ts)
- [`sld-ts`](https://github.com/jjwtay/sld-ts)
- [`shapefile-ts`](https://github.com/jjwtay/shapefile-ts)

Every new issue needs a response **and** a sign-off from **each of them** before it is implemented, whoever opened it and however small or internal the fix looks:

1. **Propose:** Write the problem, a reproduction and the proposed change in the issue, and ask each project to answer with **sign off**, **sign off with changes** or **reject**.
2. **Wait:** Do not write tests or implementation code in the repository until all projects have signed off. Reproducing the problem and trying a prototype outside the repository are fine. No answer is not a sign-off, and the sign-off of one project does not count for another.
3. **Settle changes:** After **sign off with changes**, answer each change. When something is still open, or the proposal changes later, all projects have to sign off on the new version. Keep the text of the issue up to date, so that there is one text to implement from.
4. **Implement:** Follow the TDD workflow below. If the result differs from what was agreed, say so in the issue and get a sign-off from all projects on the difference before releasing it.
5. **Open a pull request:** The projects check the result there before it is merged, as described in the next section.

The projects and xmlez post from the same GitHub account, so an answer has to say which project it is from. When working on xmlez, never sign off on behalf of any of them.

## Pull Request Workflow: Sign-Off on the Result

A change to a published package under `packages/*` reaches `main` through a pull request that all of these projects have signed off on. Changes that cannot affect a published package, such as documentation, tests and workflows, do not need their sign-off: `sign-offs.yml` passes the checks then, by the list in `scripts/sign-offs/files.ts`, unless the label `needs-sign-offs` asks for them. The commit that sets the versions of a release does not need it either.

1. **Open:** Bring the branch up to date with `main`, run `npm run check`, and open a pull request from a branch of this repository. The projects do not run code from forks. Its text has to let each project check the result without asking:
   - the issues that it implements, and the version of each text that was agreed on;
   - each condition and each test that a project asked for, and where it is met;
   - what changes in generated types, parsers and written output, and for whom;
   - every difference from what was agreed, which also goes in the issue.
2. **Ask:** When CI has passed on the last commit, add the label `needs-sign-offs`, and start one review for each project. The label alone starts nothing. It tells the reviews that they may answer, and `sign-offs.yml` that it may notify the user.
3. **Wait:** Each project answers with **Sign off**, **Object** or **Could not check** on one commit. `sign-offs.yml` turns the answers into the checks `sign-off/<project>`. Do not push while reviews are running: every push needs new answers from all projects.
4. **Settle objections:** Wait until all projects have answered, then fix everything in one push, and say in a comment what changed. When CI has passed, start all reviews again. When an objection asks for something other than what was agreed, settle it in the issue first. After two rounds of fixes with an objection left, stop and leave it to the user.
5. **Merge:** Only the user merges, after all projects have signed off on the last commit. `sign-offs.yml` mentions the user in a comment then, and also when a review is stuck.

`main` requires CI and the `sign-off/*` check of each project. The user can bypass this, and so can anything that works with the account of the user. Bypass it only to push the commit that sets the versions of a release, after the user has approved that commit. When a check does not pass, fix the cause or ask the user.

Never write an answer for a project, set a `sign-off/*` check by hand, or change `sign-offs.yml` or its scripts to get a pull request through.

## Versions

Before 1.0.0 is decided, no changeset is `major`: the packages are one `fixed` group, so one would release all of them as 1.0.0. Say in the issue whether a change is breaking by the section on versions in the root README. Put a change of behavior that is no bug fix behind an option that is off by default.

## Strict Test-Driven Development (TDD) Workflow

Every feature, bug fix, or refactor **must** follow the **Red-Green-Refactor** cycle:

1. **Red:** Write a failing test in `packages/<pkg>/tests/` that defines the expected behavior, edge cases, and public type contracts _before_ writing implementation code. Run the test suite to confirm it fails for the right reason.
2. **Green:** Write the minimum TypeScript implementation in `packages/<pkg>/src/` required to make the failing test pass.
3. **Refactor:** Clean up the implementation and tests while keeping all tests passing.

**Rules:**

- Never write production code in `packages/*/src/` without a corresponding failing test first.
- Test behavior through the package's public API surface (`src/index.ts`) whenever possible rather than testing private implementation details.
- Include type-level assertions (`expectTypeOf` or compile-time type tests) for generic or complex public TypeScript types.

## Coding Conventions

- **Strict TypeScript:** Never use `any`, `@ts-ignore`, or `@ts-expect-error` without an explicit, documented justification. Prefer `unknown` and type guards over unsafe type assertions (`as`).
- **Explicit Exports:** Explicitly type all exported functions, classes, and constants so public API contracts remain stable and self-documenting.
- **Immutability:** Prefer `readonly` properties, `as const`, and pure functions where practical.
- **Dependency Hygiene:** Keep shared tooling (`oxlint`, `oxfmt`, TypeScript, test runner) in the root `package.json`, and do not add runtime dependencies to `packages/*/package.json` unless explicitly requested.

## Performance

Speed matters much more when a **generated parser or builder is used** than when it is generated:

- **Generated code must be fast:** It runs in applications, for every document, and so do `@xmlez/adapter` and the adapters.
- **Generation may be slow:** `xml-docs`, `xsd-codegen` and `dtd` are command-line tools that run at build time. Do not make generated code slower to make generation faster.

## Documentation

The documentation site in `docs/` (VitePress) is published to GitHub Pages by `.github/workflows/docs.yml`. Its API reference is generated from the source, so keep the documentation in the code:

- **Doc Comments on Every Export:** Every export of a package's `src/index.ts` must have a TSDoc comment. `npm run docs:api` (run by `docs:build`) fails when one has none.
- **Document Where Helpful:** Describe options and their defaults (`@defaultValue`), parameters (`@param name - text`), return values (`@returns`), errors (`@throws`) and usage (`@example` with a fenced code block). Refer to other exports with `{@link Name}`; the site turns these into links.
- **Package Pages Are READMEs:** `docs/packages/*.md` include each package's `README.md`, so README changes appear on the site. Guides live in `docs/guide/`; update them when behavior or examples change.
- **What npm Refuses:** Keep an entity with the location of a file, `<!ENTITY … SYSTEM …>`, out of `packages/*/README.md`. npm takes it for an attack, and refuses to publish the package with a `403 Forbidden` that gives no reason. `scripts/tests/readmes.test.ts` checks this.
- **Libraries That Use xmlez:** The root `README.md`, `docs/index.md` and `docs/guide/introduction.md` list the projects that sign off. When one reads another version of its format, update all three. When one is added, also update the list above, `PROJECTS` in `scripts/sign-offs/answers.ts` and in `.agents/skills/issues/scripts/board.mjs`, the names in `.agents/skills/issues/SKILL.md`, the labels `awaiting:<project>` and `needs-review:<project>`, and the checks that `main` requires.
- **Generated Pages:** Never edit `docs/api/`; it is rebuilt from the source.

## Code Quality: `oxlint` and `oxfmt`

Code formatting and linting are mandatory quality gates across the entire workspace, enforced by **Oxc** tooling:

- **Formatting (`oxfmt`):** All files across the root and `packages/*` must be formatted with `oxfmt`. Never manually format code in ways that conflict with `oxfmt` output.
- **Linting (`oxlint`):** All code across `packages/*` must pass `oxlint` with zero warnings and zero errors.
- **No Inline Suppressions:** Do not add `// oxlint-disable` or `// eslint-disable` comments to bypass rules. Fix the underlying code issue instead.

## Commands

Run these commands from the repository root:

```bash
# Run all tests across packages/*
npm test

# Run tests in watch mode during TDD
npm run test:watch

# Lint entire workspace with oxlint
npx oxlint

# Format entire workspace with oxfmt
npx oxfmt

# Check formatting without modifying files
npx oxfmt --check

# Type-check all packages without emitting files
npm run typecheck

# Build all packages in packages/*
npm run build

# Preview the documentation site while editing
npm run docs:dev

# Rebuild the documentation site (API reference, then VitePress)
npm run docs:build

# Run the whole Definition of Done gate, as CI does
npm run check

# Describe a change for the next release
npm run changeset
```

## Definition of Done (Completion Gate)

Before considering any task complete, verify that all of the following pass cleanly across `packages/*`:

1. `npx oxfmt --check` passes with no unformatted files.
2. `npx oxlint` passes with 0 errors and 0 warnings.
3. Type-checking (`tsc --noEmit` / `npm run typecheck`) passes with 0 type errors across all packages.
4. `npm test` passes with 100% of new and existing tests green.
5. `npm run build` succeeds cleanly for every package under `packages/*`.
6. All `README.md` files (the root `README.md` and each `packages/*/README.md`) are updated to reflect any changes to packages, public APIs, CLI options, behavior, or examples.
7. The documentation is rebuilt: `npm run docs:build` succeeds (every public export has a doc comment, and there are no dead links), and the guides in `docs/guide/` reflect any changes.
8. A change that affects a published package (its API, behavior or generated output) has a changeset: run `npm run changeset` and commit the file it writes under `.changeset/`.

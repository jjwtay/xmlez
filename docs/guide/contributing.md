# Contributing

xmlez is an npm workspaces monorepo: every package lives in `packages/*`, and
this site lives in `docs/`. The conventions are in
[AGENTS.md](https://github.com/jjwtay/xmlez/blob/main/AGENTS.md); in short,
changes are test-driven, strictly typed, linted with oxlint and formatted
with oxfmt.

## Commands

```sh
npm install
npm test            # vitest: runtime and type-level tests
npm run typecheck   # tsc --noEmit for every package and the docs scripts
npm run lint        # oxlint, zero warnings
npm run format      # oxfmt
npm run build       # tsc -> packages/*/dist
npm run docs:build  # this site, into docs/.vitepress/dist
npm run check       # all of the above, as CI runs them
```

## Documentation

The site has three kinds of pages:

- **Guides** in `docs/guide/`, written by hand.
- **Package pages** in `docs/packages/`, which include each package's
  `README.md`. Edit the README; relative links in it are rewritten for the
  site (other packages go to their pages, files go to GitHub).
- **The API reference** in `docs/api/`, generated from the doc comments in
  the source by `docs/scripts/api.ts`. Do not edit it: it is rebuilt by
  `npm run docs:api`, which `docs:dev` and `docs:build` run first.

So document the code where it is. Every export of a package's
`src/index.ts` needs a TSDoc comment, and `docs:api` fails when one has
none. The reference renders:

- the summary, with `{@link Name}` turned into a link to that export, in
  any package;
- `@param name - text`, `@returns`, `@throws`, `@remarks` and `@example`
  (a fenced code block);
- `@deprecated` as a warning, and `@see`;
- each property's comment, with `@defaultValue`.

Other tags, such as the `@xml*` annotations, are left out.

````ts
/**
 * Formats a qualified name in Clark notation: `{namespace}local`, or `local`
 * without a namespace. {@link SchemaSet} keys its components this way.
 *
 * @example
 * ```ts
 * clarkName("urn:lib", "Book"); // "{urn:lib}Book"
 * ```
 */
export function clarkName(namespace: string | undefined, local: string): string {
````

Preview the site while you write:

```sh
npm run docs:dev
```

## Publishing the site

`.github/workflows/docs.yml` builds the site and deploys it to GitHub Pages
on every push to `main`. In the repository's settings, set **Pages → Build
and deployment → Source** to **GitHub Actions** once.

The site is built for `https://<owner>.github.io/xmlez/`. To serve it from
another path, set `DOCS_BASE` when building, for example `DOCS_BASE=/`.

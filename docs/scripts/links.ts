/**
 * Link rewriting for the package pages, which include each package's
 * README.md. A README links relative to its package directory on GitHub;
 * on the site, links to other packages go to their pages and links to files
 * go to GitHub.
 */
import path from "node:path";

/** Where the site's links point. */
export interface ReadmeLinkOptions {
  /** The GitHub repository URL. */
  readonly repository: string;
  /** Packages that have a page, by directory name under `packages/`. */
  readonly packages: readonly string[];
  /** The branch file links point at. Defaults to `main`. */
  readonly branch?: string;
}

/**
 * Rewrites a link of a package's README for the site page that includes it,
 * `packages/<name>.md`. Links on other pages, absolute links and anchors are
 * returned as they are.
 *
 * @param href - The link as written in the README.
 * @param page - The page's path relative to `docs/`, such as `packages/xsd.md`.
 */
export function readmeLink(href: string, page: string, options: ReadmeLinkOptions): string {
  const pageMatch = /^packages\/([^/]+)\.md$/.exec(page);
  if (pageMatch === null || /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(href)) {
    return href;
  }
  const hashIndex = href.indexOf("#");
  const target = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : href.slice(hashIndex);
  const file = path.posix.normalize(path.posix.join("packages", pageMatch[1] ?? "", target));
  const other = /^packages\/([^/]+)\/?$/.exec(file)?.[1];
  if (other !== undefined && options.packages.includes(other)) {
    return `/packages/${other}${hash}`;
  }
  const relative = file.replace(/\/$/, "");
  return `${options.repository}/blob/${options.branch ?? "main"}/${relative}${hash}`;
}

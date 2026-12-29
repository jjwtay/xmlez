import { defineConfig, type DefaultTheme } from "vitepress";

import { API_PACKAGES, REPOSITORY } from "../scripts/api.js";
import { readmeLink } from "../scripts/links.js";

/** The site is served from `https://<owner>.github.io/xmlez/`; set DOCS_BASE to serve it elsewhere. */
const base = process.env["DOCS_BASE"] ?? "/xmlez/";

/** Every package with a page under `packages/`, and in the API reference. */
const PACKAGES = API_PACKAGES.map((entry) => entry.slug);

const packageItems: DefaultTheme.SidebarItem[] = [
  { text: "xml-docs", link: "/packages/xml-docs" },
  { text: "xsd-codegen", link: "/packages/xsd-codegen" },
  { text: "xsd", link: "/packages/xsd" },
  { text: "dtd", link: "/packages/dtd" },
  { text: "adapter", link: "/packages/adapter" },
  { text: "adapter-fast-xml-parser", link: "/packages/adapter-fast-xml-parser" },
  { text: "adapter-domparser", link: "/packages/adapter-domparser" },
  { text: "adapter-sax", link: "/packages/adapter-sax" },
];

/** The same pages as `packageItems`, typed for the nav menu. */
const packageNavItems: DefaultTheme.NavItemWithLink[] = packageItems.flatMap((item) =>
  item.text === undefined || item.link === undefined ? [] : [{ text: item.text, link: item.link }],
);

const apiItems: DefaultTheme.SidebarItem[] = [
  { text: "Overview", link: "/api/" },
  ...API_PACKAGES.map((entry) => ({ text: entry.name, link: `/api/${entry.slug}` })),
];

const guideItems: DefaultTheme.SidebarItem[] = [
  { text: "Introduction", link: "/guide/introduction" },
  { text: "Why xmlez", link: "/guide/comparison" },
  { text: "Getting started", link: "/guide/getting-started" },
  { text: "Tutorial: XSD to a typed parser", link: "/guide/xsd-to-parser" },
  { text: "TypeScript to XSD", link: "/guide/typescript-to-xsd" },
  { text: "JSON Schema", link: "/guide/json-schema" },
  { text: "The XML tree and adapters", link: "/guide/adapters" },
  { text: "Contributing", link: "/guide/contributing" },
];

const sidebar: DefaultTheme.Sidebar = [
  { text: "Guide", items: guideItems },
  { text: "Packages", items: packageItems },
  { text: "API reference", collapsed: true, items: apiItems },
];

/** The published site. Link previews need the absolute URL of their image. */
const SITE = "https://jjwtay.github.io/xmlez/";

export default defineConfig({
  title: "xmlez",
  titleTemplate: ":title · xmlez",
  description:
    "Typed XML for TypeScript: parsers and builders from annotated types, TypeScript from XML Schema, and schemas back from TypeScript.",
  base,
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ["scripts/**", "tests/**", "README.md"],
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: `${base}logo.svg` }],
    ["meta", { property: "og:image", content: `${SITE}social.png` }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ["meta", { name: "theme-color", content: "#5b5bd6" }],
    ["meta", { property: "og:title", content: "xmlez · Typed XML for TypeScript" }],
  ],
  markdown: {
    theme: { light: "github-light", dark: "github-dark" },
    config: (md) => {
      // README links are relative to the package directory on GitHub.
      md.core.ruler.push("readme-links", (state) => {
        const page = typeof state.env.relativePath === "string" ? state.env.relativePath : "";
        for (const token of state.tokens) {
          for (const child of token.children ?? []) {
            const href = child.type === "link_open" ? child.attrGet("href") : null;
            if (href !== null) {
              child.attrSet(
                "href",
                readmeLink(href, page, { repository: REPOSITORY, packages: PACKAGES }),
              );
            }
          }
        }
      });
    },
  },
  themeConfig: {
    // Switched by the theme of the site itself, not that of the system.
    logo: { light: "/logo-wordmark.svg", dark: "/logo-wordmark-dark.svg", alt: "xmlez" },
    siteTitle: false,
    nav: [
      { text: "Guide", link: "/guide/introduction", activeMatch: "/guide/" },
      { text: "Packages", items: packageNavItems, activeMatch: "/packages/" },
      { text: "API", link: "/api/", activeMatch: "/api/" },
    ],
    sidebar,
    outline: { level: [2, 3] },
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: REPOSITORY }],
    editLink: {
      // Serialized into the client bundle: it cannot use variables of this module.
      pattern: ({ filePath }) => {
        const pkg = /^packages\/([^/]+)\.md$/.exec(filePath)?.[1];
        const file = pkg === undefined ? `docs/${filePath}` : `packages/${pkg}/README.md`;
        return `https://github.com/jjwtay/xmlez/edit/main/${file}`;
      },
      text: "Edit this page on GitHub",
    },
    footer: {
      message: "Typed XML for TypeScript.",
      copyright: `<a href="${REPOSITORY}">xmlez on GitHub</a>`,
    },
  },
});

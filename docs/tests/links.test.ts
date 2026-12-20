import { describe, expect, it } from "vitest";

import { readmeLink } from "../scripts/links.js";

const REPOSITORY = "https://github.com/jjwtay/xmlez";
const PACKAGES = ["xml-docs", "xsd", "adapter"] as const;

const rewrite = (href: string, page = "packages/xsd.md"): string =>
  readmeLink(href, page, { repository: REPOSITORY, packages: PACKAGES });

describe("readmeLink", () => {
  it("points links to other packages at their pages", () => {
    expect(rewrite("../xml-docs")).toBe("/packages/xml-docs");
    expect(rewrite("../adapter/")).toBe("/packages/adapter");
    expect(rewrite("../xml-docs#namespaces")).toBe("/packages/xml-docs#namespaces");
  });

  it("points other relative links at the package's files on GitHub", () => {
    expect(rewrite("src/model.ts")).toBe(`${REPOSITORY}/blob/main/packages/xsd/src/model.ts`);
    expect(rewrite("./tests/fixtures/a.xsd#L3")).toBe(
      `${REPOSITORY}/blob/main/packages/xsd/tests/fixtures/a.xsd#L3`,
    );
    expect(rewrite("../unlisted")).toBe(`${REPOSITORY}/blob/main/packages/unlisted`);
    expect(rewrite("../../AGENTS.md")).toBe(`${REPOSITORY}/blob/main/AGENTS.md`);
  });

  it("leaves absolute links, anchors and other pages alone", () => {
    expect(rewrite("https://example.com/a")).toBe("https://example.com/a");
    expect(rewrite("mailto:someone@example.com")).toBe("mailto:someone@example.com");
    expect(rewrite("#json-schema-tags")).toBe("#json-schema-tags");
    expect(rewrite("/guide/getting-started")).toBe("/guide/getting-started");
    expect(rewrite("../xml-docs", "guide/introduction.md")).toBe("../xml-docs");
  });
});

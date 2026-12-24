import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Resolve workspace packages to their TypeScript sources so tests never
    // depend on a prior build. Mirrors the "@xmlez/source" export condition.
    conditions: ["@xmlez/source"],
  },
  ssr: {
    resolve: {
      conditions: ["@xmlez/source"],
    },
  },
  test: {
    globalSetup: ["./vitest.global-setup.ts"],
    include: [
      "packages/*/tests/**/*.test.ts",
      "docs/tests/**/*.test.ts",
      "scripts/tests/**/*.test.ts",
    ],
    typecheck: {
      enabled: true,
      include: [
        "packages/*/tests/**/*.test.ts",
        "docs/tests/**/*.test.ts",
        "scripts/tests/**/*.test.ts",
      ],
    },
  },
});

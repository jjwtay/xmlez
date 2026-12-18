# xmlez

TypeScript monorepo (npm workspaces). The primary library lives in `packages/xmlez`.

## Getting started

```sh
npm install
npm test          # vitest (runtime + type tests)
npm run typecheck # tsc --noEmit per package
npm run build     # tsc -> packages/*/dist
npx oxlint        # lint
npx oxfmt         # format
npm run check     # full Definition-of-Done gate
```

See [AGENTS.md](./AGENTS.md) for conventions and the TDD workflow.

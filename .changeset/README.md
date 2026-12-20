# Changesets

Releases are managed with [changesets](https://github.com/changesets/changesets).
All `@xmlez/*` packages are versioned together.

- `npm run changeset`: describe a change that should be released. Commit the file it writes.
- `npm run version`: apply the pending changesets to the package versions and changelogs.
- `npm run release`: run the full check, then publish every package whose version is not on npm yet.

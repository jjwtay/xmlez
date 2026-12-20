import { glob, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT: string = path.dirname(fileURLToPath(import.meta.url));

/**
 * Removes the projects that tests write under `packages/<pkg>/tests/.tmp`. They
 * have to live inside the packages (so that `@xmlez/*` resolves from them as it
 * does for a consumer), which means nothing else ever clears them.
 */
async function removeTestProjects(): Promise<void> {
  for await (const directory of glob("packages/*/tests/.tmp", { cwd: ROOT })) {
    await rm(path.join(ROOT, directory), { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Clears what an interrupted run left behind, and returns the teardown that clears this run's. */
export default async function setup(): Promise<() => Promise<void>> {
  await removeTestProjects();
  return removeTestProjects;
}

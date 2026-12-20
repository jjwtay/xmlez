/** Import specifiers and namespace names for the annotated files. */

import path from "node:path";

export function moduleSpecifier(from: string, to: string, extension: string): string {
  const relative = path
    .relative(path.dirname(from), to)
    .split(path.sep)
    .join("/")
    .replace(/\.(?:d\.)?[mc]?tsx?$/, extension);
  return relative.startsWith(".") ? relative : `./${relative}`;
}

export function namespaceFor(fileName: string, taken: Set<string>): string {
  const base = `$${path
    .basename(fileName)
    .replace(/\..*$/, "")
    .replace(/[^\w$]/g, "_")}`;
  let candidate = base;
  for (let suffix = 2; taken.has(candidate); suffix++) {
    candidate = `${base}${suffix}`;
  }
  taken.add(candidate);
  return candidate;
}

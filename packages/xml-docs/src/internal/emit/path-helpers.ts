/** The runtime helpers that give each element of an array of several names its path, for errors and reports. */

import type { Helper } from "./context.js";

/**
 * The index in a path counts the elements with the name that the path shows,
 * which is the local one. So two elements never have the same path, also when
 * their names differ only in the namespace.
 */
export const PATH_HELPERS: readonly Helper[] = [
  {
    // The path of an element in a short array, where this is the fastest.
    name: "pathAmong",
    code: `function pathAmong(found: readonly Child[], child: Child, path: string): string {
  const { name } = child;
  const local = localName(name);
  let index = 0;
  for (const other of found) {
    if (other === child) {
      break;
    }
    if (other.name === name || (other.name.endsWith(local) && localName(other.name) === local)) {
      index++;
    }
  }
  return path + "/" + local + "[" + index + "]";
}`,
  },
  {
    // What the paths of the elements with one name have in common, and the next index.
    name: "PathStart",
    code: `interface PathStart {
  readonly name: string;
  readonly local: string;
  readonly start: string;
  next: number;
}`,
  },
  {
    // The path of the next element in a long array. Looked up by the full name,
    // which is there already, while a local one has to be cut out of it. A list
    // is faster than a map here, since an array seldom has many names.
    name: "nextPath",
    code: `function nextPath(starts: PathStart[], name: string, path: string): string {
  let next = starts.find((start) => start.name === name);
  if (next === undefined) {
    const local = localName(name);
    next = starts.find((start) => start.local === local);
    if (next === undefined) {
      next = { name, local, start: path + "/" + local + "[", next: 0 };
      starts.push(next);
    }
  }
  return next.start + next.next++ + "]";
}`,
  },
  {
    // What `pathIn` keeps for an array, when it is long.
    name: "pathStarts",
    code: `function pathStarts(found: readonly Child[]): PathStart[] | undefined {
  return found.length > 8 ? [] : undefined;
}`,
  },
  {
    // The path of an element of an array. They have to be asked for in the
    // order of the array, once each.
    name: "pathIn",
    code: `function pathIn(
  found: readonly Child[],
  child: Child,
  path: string,
  starts: PathStart[] | undefined,
): string {
  return starts === undefined
    ? pathAmong(found, child, path)
    : nextPath(starts, child.name, path);
}`,
  },
];

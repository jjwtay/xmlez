/** The error for names in the option `ordered` that cannot be ordered, with advice only where it helps. */

import { type OrderProblem, noOrderMessage } from "./ordered-types.js";

function messageOf(problem: OrderProblem): string {
  const { name } = problem;
  switch (problem.kind) {
    case "base":
      return `ordered: "${name}" loses its order in its base type: name "${problem.base}"`;
    case "wildcard":
      return `ordered: the order of "${name}" cannot be kept, since an xs:any is part of it`;
    case "nothing":
      return noOrderMessage(name);
  }
}

/** The message for a type that is named, when a base type that it needs has a problem itself. */
function messageOfBase(
  name: string,
  losesOrder: boolean,
  { kind, name: base }: OrderProblem,
): string {
  if (kind === "wildcard") {
    return `ordered: the order of "${name}" cannot be kept, since that of its base type "${base}" cannot: an xs:any is part of it`;
  }
  return losesOrder
    ? `ordered: the order of "${name}" cannot be kept, since its base type "${base}" has no order to keep`
    : noOrderMessage(name);
}

/**
 * The message for the first problem with the names. The advice to name a base
 * type is followed first: when it ends in another problem, that one is told.
 *
 * @param names - The names that were given.
 * @param first - The problem with them.
 * @param problemWith - Generates with other names, and gives the problem with those.
 */
export function orderedMessage(
  names: readonly string[],
  first: OrderProblem,
  problemWith: (names: readonly string[]) => OrderProblem | undefined,
): string {
  /** For each name, the given one whose advice led to it, and if that one loses an order. */
  const origins = new Map(names.map((name) => [name, { name, losesOrder: false }]));
  let problem: OrderProblem | undefined = first;
  while (problem !== undefined) {
    const origin = origins.get(problem.name);
    const isGiven = origin === undefined || origin.name === problem.name;
    if (problem.kind !== "base") {
      return isGiven ? messageOf(problem) : messageOfBase(origin.name, origin.losesOrder, problem);
    }
    if (origins.has(problem.base)) {
      break;
    }
    origins.set(
      problem.base,
      isGiven ? { name: problem.name, losesOrder: problem.losesOrder } : origin,
    );
    problem = problemWith([...origins.keys()]);
  }
  return messageOf(first);
}

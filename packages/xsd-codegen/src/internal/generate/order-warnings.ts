/** Warnings for elements that are written in another order than a document can have them. */

import { type ComplexType, splitClarkName } from "@xmlez/xsd";
import { type Step, contentOrderOf } from "./content-order.js";
import type { Context } from "./decl.js";
import type { GeneratorState } from "./state.js";

/**
 * The place of each step's property among the others. An element's property is
 * where the element is first. When an extension declares an element of its base
 * type again, the last declaration counts, so it is where the element is first
 * in the last type that has it. The wildcards' is where the last of them is.
 * Mixed content has one property for all elements, before the wildcards'.
 */
function placesOf(
  steps: readonly Step[],
  starts: readonly number[],
  isMixed: boolean,
): readonly number[] {
  const lastWildcard = steps.findLastIndex((step) => step.names === undefined);
  /** The first step with the same element, for each step. */
  const firsts: number[] = [];
  /** The place of what is first at a step. A later type moves it. */
  const placeOfFirst = new Map<number, number>();
  for (const [index, { elements }] of steps.entries()) {
    const same = steps
      .slice(0, index)
      .findIndex((step) => step.elements.some((element) => elements.includes(element)));
    const first = firsts[same] ?? index;
    firsts.push(first);
    const start = starts.findLast((candidate) => candidate <= index) ?? 0;
    if ((placeOfFirst.get(first) ?? -1) < start) {
      placeOfFirst.set(first, index);
    }
  }
  return steps.map(({ names }, index) => {
    if (names === undefined) {
      return isMixed ? steps.length : lastWildcard;
    }
    return isMixed ? 0 : (placeOfFirst.get(firsts[index] ?? index) ?? index);
  });
}

/** The elements of a step that other steps have too, or its own name if it has only one. */
function sharedNames(steps: readonly Step[], index: number): readonly string[] {
  const { names = [], elements = [] } = steps[index] ?? {};
  if (names.length === 1) {
    return names;
  }
  const others = new Set(steps.flatMap((step, other) => (other === index ? [] : step.elements)));
  return elements.filter((element) => others.has(element));
}

const listOf = (names: ReadonlySet<string>): string =>
  [...names].map((key) => `"${splitClarkName(key).local}"`).join(", ");

/**
 * Warns when something can come before something else in a document, but is
 * written after it. There is one warning for each cause: a repetition, an
 * element with more than one place, and a wildcard. What only concerns a base
 * type is left to the warning of that type.
 *
 * `isMixed` is for content that is read as one list of text and elements.
 */
export function warnContentOrder(
  state: GeneratorState,
  node: ComplexType,
  isMixed: boolean,
  context: Context,
): void {
  const { steps, precedences, starts } = contentOrderOf(state, node, context.document);
  const places = placesOf(steps, starts, isMixed);
  const inherited = starts.at(-1) ?? 0;
  const basePlaces = placesOf(steps.slice(0, inherited), starts.slice(0, -1), false);
  /** Whether the base type loses the order of two steps by itself. */
  const isLostInBase = (before: number, after: number): boolean => {
    const [first, second] = [basePlaces[before], basePlaces[after]];
    return first !== undefined && second !== undefined && first > second;
  };
  let repeated: "sequence" | "choice" | undefined;
  /** Pairs of places whose order a repetition loses already. */
  const lost = new Set<string>();
  const late: { readonly before: number; readonly after: number }[] = [];
  for (const precedence of precedences) {
    for (let before = precedence.before[0]; before < precedence.before[1]; before++) {
      for (let after = precedence.after[0]; after < precedence.after[1]; after++) {
        const [first = 0, second = 0] = [places[before], places[after]];
        if (first <= second || isLostInBase(before, after)) {
          continue;
        }
        if (precedence.repeated === undefined) {
          late.push({ before, after });
        } else {
          repeated = repeated === "choice" ? repeated : precedence.repeated;
          lost.add(`${first} ${second}`);
        }
      }
    }
  }
  // A repeated choice that is not one array has its warning already.
  const isWarned = state.warnedChoices.has(context.label);
  if (repeated !== undefined && !isWarned) {
    state.warn(context, `the order of elements in a repeated ${repeated} is not kept`);
  }
  const severalPlaces = new Set<string>();
  const afterWildcard = new Set<string>();
  for (const { before, after } of late) {
    const [first = 0, second = 0] = [places[before], places[after]];
    if (lost.has(`${first} ${second}`)) {
      continue;
    }
    if (steps[before]?.names === undefined) {
      steps[after]?.names?.forEach((name) => afterWildcard.add(name));
      continue;
    }
    if (isWarned) {
      continue;
    }
    // One of the two is written somewhere else than where it is here.
    if (first > before) {
      sharedNames(steps, before).forEach((name) => severalPlaces.add(name));
    }
    if (second < after) {
      sharedNames(steps, after).forEach((name) => severalPlaces.add(name));
    }
  }
  if (severalPlaces.size > 0) {
    state.warn(
      context,
      `the order of an element with more than one place in the content is not kept: ${listOf(severalPlaces)}`,
    );
  }
  if (afterWildcard.size > 0) {
    state.warn(
      context,
      `the order of an xs:any and the elements that can follow it is not kept: ${listOf(afterWildcard)}`,
    );
  }
}

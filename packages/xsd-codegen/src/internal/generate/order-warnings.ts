/** Warnings for elements that are written in another order than a document can have them. */

import { type ComplexType, splitClarkName } from "@xmlez/xsd";
import { type Step, contentOrderOf } from "./content-order.js";
import type { Context } from "./decl.js";
import type { GeneratorState } from "./state.js";

/**
 * The place of each step's property among the others. An element's property is
 * where the element is first, and the wildcards' is where the last of them is.
 * Mixed content has one property for all elements, before the wildcards'.
 */
function placesOf(steps: readonly Step[], isMixed: boolean): readonly number[] {
  const lastWildcard = steps.findLastIndex((step) => step.names === undefined);
  const places: number[] = [];
  for (const [index, { names, elements }] of steps.entries()) {
    if (names === undefined) {
      places.push(isMixed ? steps.length : lastWildcard);
    } else if (isMixed) {
      places.push(0);
    } else {
      const same = steps
        .slice(0, index)
        .findIndex((step) => step.elements.some((element) => elements.includes(element)));
      places.push(places[same] ?? index);
    }
  }
  return places;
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
  const { steps, precedences, inherited } = contentOrderOf(state, node, context.document);
  const places = placesOf(steps, isMixed);
  let repeated: "sequence" | "choice" | undefined;
  /** Pairs of places whose order a repetition loses already. */
  const lost = new Set<string>();
  const late: { readonly before: number; readonly after: number }[] = [];
  for (const precedence of precedences) {
    for (let before = precedence.before[0]; before < precedence.before[1]; before++) {
      for (let after = precedence.after[0]; after < precedence.after[1]; after++) {
        const [first = 0, second = 0] = [places[before], places[after]];
        if (first <= second) {
          continue;
        }
        if (precedence.repeated === undefined) {
          late.push({ before, after });
        } else if (before >= inherited || after >= inherited) {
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
    const step = steps[after];
    if (step?.names === undefined || lost.has(`${places[before]} ${places[after]}`)) {
      continue;
    }
    if (steps[before]?.names === undefined) {
      step.names.forEach((name) => afterWildcard.add(name));
    } else if (!isWarned && (before >= inherited || after >= inherited)) {
      const earlier = new Set(steps.slice(0, after).flatMap(({ elements }) => elements));
      const shared = step.elements.filter((element) => earlier.has(element));
      // An element's own name says more than those of its substitutes.
      const names = step.names.length === 1 ? step.names : shared;
      names.forEach((name) => severalPlaces.add(name));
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

/** Warnings for elements that are written in another order than a document can have them. */

import { clarkName, splitClarkName } from "@xmlez/xsd";
import { type Step, contentOrderOf } from "./content-order.js";
import type { Prop, Source } from "./decl.js";
import type { GeneratorState } from "./state.js";

/**
 * The place of each step's property among those of a type and its base types,
 * in the order they are written in; `undefined` for a step without one.
 */
function placesOf(
  steps: readonly Step[],
  written: readonly Prop[],
): readonly (number | undefined)[] {
  const places = new Map<string, number>();
  for (const [index, prop] of written.entries()) {
    if (prop.tag !== "element") {
      continue;
    }
    for (const { namespace, xmlName = "" } of prop.members ?? [prop]) {
      const element = clarkName(namespace, xmlName);
      places.set(element, places.get(element) ?? index);
    }
  }
  const wildcard = written.findIndex((prop) => prop.tag === "any");
  return steps.map(({ names, elements }) =>
    names === undefined
      ? wildcard
      : elements
          .map((element) => places.get(element))
          .reduce((a, b) => (a === undefined || (b !== undefined && b < a) ? b : a), undefined),
  );
}

/** The names of a step for the elements that other steps have too. */
function sharedNames(steps: readonly Step[], index: number): readonly string[] {
  const { names = [], elements = [] } = steps[index] ?? {};
  const others = new Set(steps.flatMap((step, other) => (other === index ? [] : step.elements)));
  const shared = elements.filter((element) => others.has(element));
  // An element's own name says more than those of its substitutes.
  return shared.length > 0 && names.length === 1 ? names : shared;
}

const listOf = (names: ReadonlySet<string>): string =>
  [...names].map((key) => `"${splitClarkName(key).local}"`).join(", ");

/**
 * Warns when something can come before something else in a document, but is
 * written after it. There is one warning for each cause: a repetition, an
 * element with more than one place, and a wildcard. What only concerns a base
 * type is left to the warning of that type.
 *
 * `written` are the properties of the type and its base types in the order they
 * are written in, and `base` those of the base type by itself.
 */
export function warnContentOrder(
  state: GeneratorState,
  { node, context }: Source,
  written: readonly Prop[],
  base: readonly Prop[],
): void {
  const { steps, precedences, inherited } = contentOrderOf(state, node, context.document);
  const places = placesOf(steps, written);
  const basePlaces = placesOf(steps.slice(0, inherited), base);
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
        const [first, second] = [places[before], places[after]];
        if (
          first === undefined ||
          second === undefined ||
          first <= second ||
          isLostInBase(before, after)
        ) {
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
    if (lost.has(`${places[before]} ${places[after]}`)) {
      continue;
    }
    if (steps[before]?.names === undefined) {
      steps[after]?.names?.forEach((name) => afterWildcard.add(name));
      continue;
    }
    if (isWarned) {
      continue;
    }
    // One of the two is written where the same element is elsewhere: before
    // here, or in the place of an extension that declares it again.
    const isEarlier = places.indexOf(places[after]) < after;
    for (const name of sharedNames(steps, isEarlier ? after : before)) {
      severalPlaces.add(name);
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

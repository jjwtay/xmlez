/** Warnings for what an element supports on its own, but not as a member of a union. */

import { clarkName, splitClarkName } from "@xmlez/xsd";
import type { Prop, Source } from "./decl.js";
import type { GeneratorState } from "./state.js";

/**
 * Warns about elements that lose `xsi:type` or `xsi:nil` because they were
 * merged into a union. What was merged in `base`, the properties of the base
 * type, has the warning of that type.
 */
export function warnMergedElements(
  state: GeneratorState,
  props: readonly Prop[],
  base: readonly Prop[],
  { context }: Source,
): void {
  const known = new Set(base.flatMap((prop) => prop.merged ?? []));
  const merged = props.flatMap((prop) => prop.merged ?? []).filter((prop) => !known.has(prop));
  const warn = (what: string, losing: readonly Prop[]): void => {
    const names = new Set(losing.map((prop) => clarkName(prop.namespace, prop.xmlName ?? "")));
    if (names.size > 0) {
      const list = [...names].map((name) => `"${splitClarkName(name).local}"`).join(", ");
      state.warn(
        context,
        `${what} is not supported for an element that is also in a union of elements: ${list}`,
      );
    }
  };
  warn(
    "xsi:type",
    merged.filter((prop) => prop.typed === true),
  );
  warn(
    "xsi:nil",
    merged.filter((prop) => prop.nillable === true),
  );
}

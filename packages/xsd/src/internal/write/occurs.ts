/** Builds `minOccurs` and `maxOccurs` attributes. */

import type { Element } from "../../model.js";
import type { Occurs } from "../annotations.js";

function maxOccursOf(occurs: Occurs): Pick<Element, "maxOccurs"> {
  if (occurs.max === 1) {
    return {};
  }
  return { maxOccurs: occurs.max ?? "unbounded" };
}

export function occursAttributes(occurs: Occurs): Pick<Element, "minOccurs" | "maxOccurs"> {
  return { ...(occurs.min === 1 ? {} : { minOccurs: occurs.min }), ...maxOccursOf(occurs) };
}

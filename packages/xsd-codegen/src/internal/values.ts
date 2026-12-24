/** Which texts a simple type takes, and what it reads them as. */

import { type SimpleInfo, hasIntegers } from "./simple.js";

/** An integer, a decimal and any number, as XML Schema writes them. */
const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const NUMBER = /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[+-]?INF|NaN)$/;
const BOOLEAN = /^(?:true|false|0|1)$/;

/** Whether a text is written as a number of the type, whatever its bounds are. */
export function isNumber(info: SimpleInfo, text: string): boolean {
  const lexical = hasIntegers(info) ? INTEGER : info.decimal === true ? DECIMAL : NUMBER;
  return lexical.test(text.trim());
}

function isWithinBounds(info: SimpleInfo, text: string): boolean {
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = info.constraints ?? {};
  const number = Number(text);
  return !(
    (minimum !== undefined && number < minimum) ||
    (maximum !== undefined && number > maximum) ||
    (exclusiveMinimum !== undefined && number <= exclusiveMinimum) ||
    (exclusiveMaximum !== undefined && number >= exclusiveMaximum)
  );
}

/**
 * What a type reads a text as: "value" for a number or a boolean, which can be
 * written in other ways too, and "text" for a string. It is `undefined` when
 * the type does not take the text, or when that is not known.
 *
 * In doubt it is not "text", since a valid value would be rejected then.
 */
export function readsAs(info: SimpleInfo, text: string): "value" | "text" | undefined {
  if (info.list === true) {
    return undefined;
  }
  if (info.members !== undefined) {
    for (const member of info.members) {
      const read = readsAs(member, text);
      if (read !== undefined) {
        const isTaken =
          info.narrowed !== true && (info.listed === undefined || info.listed.includes(text));
        return read === "text" && !isTaken ? undefined : read;
      }
    }
    return undefined;
  }
  switch (info.category) {
    case "boolean":
      return BOOLEAN.test(text.trim()) ? "value" : undefined;
    case "number":
      if (isNumber(info, text) && isWithinBounds(info, text)) {
        return "value";
      }
      return info.literals?.includes(text) === true ? "text" : undefined;
    case "string":
      return info.literals?.includes(text) === true ||
        (info.anyText === true && info.narrowed !== true)
        ? "text"
        : undefined;
  }
}

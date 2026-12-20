/** Translates JSON Schema (ECMAScript) patterns to XSD patterns. */

/** Characters that need a backslash in an XSD regular expression. */
const XSD_META: ReadonlySet<string> = new Set("\\|.-^?*+{}()[]");

function literal(char: string, inClass: boolean): string {
  // `-` and `^` are literal in a class unless they could start a range or a negation.
  if (inClass && char !== "\\" && char !== "[" && char !== "]" && char !== "-" && char !== "^") {
    return char;
  }
  return XSD_META.has(char) ? `\\${char}` : char;
}

/** The character a `\u`, `\u{…}` or `\x` escape at `index` (after the backslash) stands for, and its length. */
function codeEscape(pattern: string, index: number): [string, number] | undefined {
  const rest = pattern.slice(index);
  const match = /^(?:u\{([\dA-Fa-f]{1,6})\}|u([\dA-Fa-f]{4})|x([\dA-Fa-f]{2}))/.exec(rest);
  const hex = match?.[1] ?? match?.[2] ?? match?.[3];
  if (match === null || hex === undefined) {
    return undefined;
  }
  const code = Number.parseInt(hex, 16);
  // Characters XML cannot hold cannot be in a pattern facet either.
  const allowed =
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff);
  return allowed ? [String.fromCodePoint(code), match[0].length] : undefined;
}

/** The index of the `)` closing the group that opens at `start`, skipping escapes and classes. */
function closingParen(text: string, start: number): number | undefined {
  let depth = 0;
  let inClass = false;
  for (let index = start; index < text.length; index++) {
    const char = text.charAt(index);
    if (char === "\\") {
      index++;
    } else if (inClass) {
      inClass = char !== "]";
    } else if (char === "[") {
      inClass = true;
    } else if (char === "(") {
      depth++;
    } else if (char === ")") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return undefined;
}

/**
 * XSD patterns that must all match, for an ECMAScript one. Besides what
 * {@link toXsdPattern} reads, this reads patterns that must all match written
 * as lookaheads, `^(?=(?:A)$)(?=(?:B)$)(?:C)$`, as @xmlez/xsd-codegen writes
 * the patterns of several derivation steps.
 */
export function toXsdPatternSteps(pattern: string): string[] | undefined {
  const steps: string[] = [];
  let rest = pattern;
  while (rest.startsWith("^(?=")) {
    const close = closingParen(rest, 1);
    const inner = close === undefined ? undefined : rest.slice(4, close);
    if (close === undefined || inner === undefined || !inner.endsWith("$")) {
      return undefined;
    }
    const step = toXsdPattern(`^${inner}`);
    if (step === undefined) {
      return undefined;
    }
    steps.push(step);
    rest = `^${rest.slice(close + 1)}`;
  }
  const last = toXsdPattern(rest);
  return last === undefined ? undefined : [...steps, last];
}

/** Whether the group opened at the start of `xsd` closes at its end. */
function wrappedInGroup(xsd: string): boolean {
  return xsd.startsWith("(") && closingParen(xsd, 0) === xsd.length - 1;
}

/**
 * An ECMAScript regular expression, which JSON Schema searches for anywhere
 * in a value, as an XSD one, which must match the whole value; `undefined`
 * when it uses what XSD cannot say (lookarounds, backreferences, word
 * boundaries, lazy quantifiers, anchors inside it, `\w` and `\s`, which XSD
 * reads differently).
 */
export function toXsdPattern(pattern: string): string | undefined {
  const anchoredStart = pattern.startsWith("^");
  let end = pattern.length;
  let backslashes = 0;
  for (let index = end - 2; index >= 0 && pattern.charAt(index) === "\\"; index--) {
    backslashes++;
  }
  const anchoredEnd = pattern.endsWith("$") && backslashes % 2 === 0 && end > 0;
  if (anchoredEnd) {
    end--;
  }
  const body = pattern.slice(anchoredStart ? 1 : 0, Math.max(end, anchoredStart ? 1 : 0));
  let out = "";
  let inClass = false;
  let classEmpty = false;
  let depth = 0;
  let alternation = false;
  let afterQuantifier = false;
  for (let index = 0; index < body.length; index++) {
    const char = body.charAt(index);
    const quantified = afterQuantifier;
    afterQuantifier = false;
    if (char === "\\") {
      classEmpty = false;
      const next = body.charAt(index + 1);
      if ("dDnrt".includes(next) && next !== "") {
        out += `\\${next}`;
        index++;
      } else if (next === "p" || next === "P") {
        const match = /^[pP]\{([A-Z][a-z]?)\}/.exec(body.slice(index + 1));
        if (match === null) {
          return undefined;
        }
        out += `\\${match[0]}`;
        index += match[0].length;
      } else if (next === "u" || next === "x") {
        const escaped = codeEscape(body, index + 1);
        if (escaped === undefined) {
          return undefined;
        }
        out += literal(escaped[0], inClass);
        index += escaped[1];
      } else if (next !== "" && !/[\dA-Za-z]/.test(next)) {
        // An escaped punctuation character stands for itself.
        out += literal(next, inClass);
        index++;
      } else {
        return undefined;
      }
    } else if (inClass) {
      if (char === "]") {
        // `[]` matches nothing and `[^]` anything in ECMAScript; XSD has neither.
        if (classEmpty) {
          return undefined;
        }
        inClass = false;
        out += char;
      } else {
        out += char === "[" ? "\\[" : char;
        classEmpty = false;
      }
    } else if (char === "[") {
      inClass = true;
      classEmpty = true;
      if (body.charAt(index + 1) === "^") {
        out += "[^";
        index++;
      } else {
        out += "[";
      }
    } else if (char === "(") {
      if (body.startsWith("(?:", index)) {
        index += 2;
      } else if (body.charAt(index + 1) === "?") {
        return undefined;
      }
      depth++;
      out += "(";
    } else if (char === ")") {
      depth--;
      out += ")";
    } else if (char === "|") {
      alternation ||= depth === 0;
      out += "|";
    } else if (char === "^" || char === "$") {
      return undefined;
    } else if (char === "*" || char === "+" || char === "?") {
      if (char === "?" && quantified) {
        return undefined;
      }
      out += char;
      afterQuantifier = true;
    } else if (char === "{") {
      const match = /^\{\d+(,\d*)?\}/.exec(body.slice(index));
      if (match === null) {
        out += "\\{";
      } else {
        out += match[0];
        index += match[0].length - 1;
        afterQuantifier = true;
      }
    } else if (char === "}") {
      out += "\\}";
    } else {
      out += char;
    }
  }
  // `^a|b$` anchors each alternative, not the whole.
  if (inClass || depth !== 0 || (alternation && (anchoredStart || anchoredEnd))) {
    return undefined;
  }
  if (anchoredStart && anchoredEnd) {
    return wrappedInGroup(out) ? out.slice(1, -1) : out;
  }
  const group = wrappedInGroup(out) ? out : `(${out})`;
  return `${anchoredStart ? "" : ".*"}${group}${anchoredEnd ? "" : ".*"}`;
}

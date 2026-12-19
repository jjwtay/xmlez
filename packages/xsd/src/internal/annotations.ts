/**
 * The `@xsd*` annotation syntax: `key=value` lists and the content grammar of
 * `@xsdContent`. See the package README for the vocabulary.
 */

/** `key=value` pairs; a value with spaces is a JSON string, e.g. `doc="Some text"`. */
export function parseAttributes(text: string): ReadonlyMap<string, string> | string {
  const result = new Map<string, string>();
  const pattern = /\s*([A-Za-z][\w-]*)=("(?:[^"\\]|\\.)*"|[^\s"]*)/y;
  let index = 0;
  const trimmed = text.trim();
  while (index < trimmed.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(trimmed);
    const [, key, value] = match ?? [];
    if (match === null || key === undefined || value === undefined) {
      return `Expected key=value at "${trimmed.slice(index)}"`;
    }
    result.set(key, value.startsWith('"') ? jsonString(value) : value);
    index = pattern.lastIndex;
    while (trimmed[index] === " " || trimmed[index] === "\t" || trimmed[index] === "\n") {
      index++;
    }
  }
  return result;
}

/** Writes `key=value` pairs, quoting values that need it. */
export function formatAttributes(entries: readonly (readonly [string, string])[]): string {
  return entries.map(([key, value]) => `${key}=${quote(value)}`).join(" ");
}

/** A value as written in annotations: bare, or a JSON string when it has spaces or quotes. */
export function quote(value: string): string {
  return value === "" || /[\s"=(){}[\],@]|\*\//.test(value) ? json(value) : value;
}

/**
 * A JSON string that is safe inside a JSDoc comment: `@` (which could start a
 * tag) and the `/` of `*\/` (which would end the comment) are escaped.
 */
function json(value: string): string {
  return JSON.stringify(value).replaceAll("@", "\\u0040").replaceAll("*/", "*\\/");
}

function jsonString(text: string): string {
  const value: unknown = JSON.parse(text);
  return typeof value === "string" ? value : text;
}

/** How often a particle of an `@xsdContent` model occurs: `{0,*}` is `{ min: 0, max: undefined }`. */
export interface Occurs {
  readonly min: number;
  /** `undefined` for `unbounded`. */
  readonly max: number | undefined;
}

/**
 * A particle of an `@xsdContent` content model, as {@link parseContent} reads
 * it and {@link formatContent} writes it: a model group, a reference to a
 * global element, a local element, or a wildcard.
 */
export type ContentParticle =
  | {
      readonly kind: "sequence" | "choice" | "all";
      readonly occurs: Occurs;
      readonly doc: string | undefined;
      readonly particles: readonly ContentParticle[];
    }
  | { readonly kind: "ref"; readonly name: string; readonly occurs: Occurs }
  | {
      readonly kind: "element";
      /** A property of the type; or, with attributes, a local element's name. */
      readonly property: string;
      /** For an element without a property: `type`, `default`, `doc` … */
      readonly attributes: ReadonlyMap<string, string>;
      readonly occurs: Occurs;
    }
  | {
      readonly kind: "any";
      readonly attributes: ReadonlyMap<string, string>;
      readonly occurs: Occurs;
    };

const ONCE: Occurs = { min: 1, max: 1 };

/**
 * Parses an `@xsdContent` grammar:
 *
 * ```text
 * particle = model | "ref" QName occurs? | "element" property occurs? | "any" attrs? occurs?
 * model    = ("sequence" | "choice" | "all") occurs? doc? "(" [particle {"," particle}] ")"
 * occurs   = "{" min "," (max | "*") "}"
 * attrs    = "[" key=value {" " key=value} "]"
 * doc      = a JSON string
 * ```
 */
export function parseContent(text: string): ContentParticle | string {
  const tokens = [...text.matchAll(/"(?:[^"\\]|\\.)*"|[(){}[\],*]|[^\s(){}[\],*"]+/g)].map(
    (match) => match[0],
  );
  let position = 0;
  const peek = (): string | undefined => tokens[position];
  const next = (): string | undefined => tokens[position++];
  const expect = (token: string): void => {
    const found = next();
    if (found !== token) {
      throw new SyntaxError(`Expected "${token}" but found ${describe(found)}`);
    }
  };

  const occurs = (): Occurs => {
    if (peek() !== "{") {
      return ONCE;
    }
    next();
    const min = Number(next());
    expect(",");
    const maxToken = next();
    const max = maxToken === "*" ? undefined : Number(maxToken);
    expect("}");
    if (!Number.isInteger(min) || (max !== undefined && !Number.isInteger(max))) {
      throw new SyntaxError("Occurrences must be whole numbers or *");
    }
    return { min, max };
  };

  /** Optional `[key=value …]`. */
  const bracketed = (): ReadonlyMap<string, string> => {
    if (peek() !== "[") {
      return new Map();
    }
    next();
    const parts: string[] = [];
    while (peek() !== "]" && peek() !== undefined) {
      parts.push(next() ?? "");
    }
    expect("]");
    const parsed = parseAttributes(
      parts.reduce(
        (joined, part) =>
          joined === "" || joined.endsWith("=") ? joined + part : `${joined} ${part}`,
        "",
      ),
    );
    if (typeof parsed === "string") {
      throw new SyntaxError(parsed);
    }
    return parsed;
  };

  const particle = (): ContentParticle => {
    const word = next();
    switch (word) {
      case "sequence":
      case "choice":
      case "all": {
        const groupOccurs = occurs();
        const docToken = peek()?.startsWith('"') === true ? next() : undefined;
        expect("(");
        const particles: ContentParticle[] = [];
        while (peek() !== ")") {
          particles.push(particle());
          if (peek() === ",") {
            next();
          } else if (peek() !== ")") {
            throw new SyntaxError(`Expected "," or ")" but found ${describe(peek())}`);
          }
        }
        expect(")");
        return {
          kind: word,
          occurs: groupOccurs,
          doc: docToken === undefined ? undefined : jsonString(docToken),
          particles,
        };
      }
      case "ref":
      case "element": {
        const name = next();
        if (name === undefined || /^[(){}[\],*"]/.test(name)) {
          throw new SyntaxError(`Expected a name after "${word}" but found ${describe(name)}`);
        }
        if (word === "ref") {
          return { kind: "ref", name, occurs: occurs() };
        }
        const attributes = bracketed();
        return { kind: "element", property: name, attributes, occurs: occurs() };
      }
      case "any": {
        const attributes = bracketed();
        return { kind: "any", attributes, occurs: occurs() };
      }
      default:
        throw new SyntaxError(`Expected a particle but found ${describe(word)}`);
    }
  };

  try {
    const result = particle();
    if (position < tokens.length) {
      throw new SyntaxError(`Unexpected ${describe(peek())}`);
    }
    return result;
  } catch (error) {
    return error instanceof SyntaxError ? error.message : String(error);
  }
}

function describe(token: string | undefined): string {
  return token === undefined ? "the end" : `"${token}"`;
}

function formatBracketed(attributes: ReadonlyMap<string, string>): string {
  return attributes.size === 0 ? "" : `[${formatAttributes([...attributes])}]`;
}

function formatOccurs({ min, max }: Occurs): string {
  return min === 1 && max === 1 ? "" : `{${min},${max === undefined ? "*" : max}}`;
}

/** Writes a content particle in the `@xsdContent` grammar. */
export function formatContent(particle: ContentParticle): string {
  switch (particle.kind) {
    case "sequence":
    case "choice":
    case "all":
      return `${particle.kind}${formatOccurs(particle.occurs)}${
        particle.doc === undefined ? "" : ` ${json(particle.doc)} `
      }(${particle.particles.map(formatContent).join(", ")})`;
    case "ref":
      return `ref ${particle.name}${formatOccurs(particle.occurs)}`;
    case "element":
      return `element ${particle.property}${formatBracketed(particle.attributes)}${formatOccurs(particle.occurs)}`;
    case "any":
      return `any${formatBracketed(particle.attributes)}${formatOccurs(particle.occurs)}`;
  }
}

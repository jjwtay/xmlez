/** Reads the text of a DTD: declarations, comments, sections and references. */

import { readAttributes } from "./attribute-list.js";
import { readContentModel } from "./content-model.js";
import { documentation } from "./documentation.js";
import { readEntity } from "./entity.js";
import { isName } from "./names.js";
import { entityText, expand, type OpenEntities } from "./references.js";
import type { ReadState } from "./state.js";
import { excerpt, fail, type DtdText, type TextPosition } from "./text.js";

const SPACE = /\s*/y;
const REFERENCE = /%([^\s;%"'<>&]+);/y;
const SECTION_EDGE = /<!\[|\]\]>/g;

/** Where `end` is found from an offset on. */
function find(end: string, from: number, position: TextPosition): number {
  const found = position.source.text.indexOf(end, from);
  return found === -1 ? fail(`No ${end} found`, position) : found;
}

/** The offset after the `]]>` of an ignored section, which can have sections in it. */
function skipIgnored(from: number, position: TextPosition): number {
  let depth = 1;
  SECTION_EDGE.lastIndex = from;
  while (depth > 0) {
    const edge = SECTION_EDGE.exec(position.source.text);
    if (edge === null) {
      return fail("No ]]> found", position);
    }
    depth += edge[0] === "]]>" ? -1 : 1;
  }
  return SECTION_EDGE.lastIndex;
}

/** The offset of the `>` of a declaration, which can have others in its literals. */
function declarationEnd(from: number, position: TextPosition): number {
  const { text } = position.source;
  for (let at = from; at !== 0 && at < text.length; at++) {
    const char = text[at];
    if (char === ">") {
      return at;
    }
    if (char === '"' || char === "'") {
      at = text.indexOf(char, at + 1);
      if (at === -1) {
        break;
      }
    }
  }
  return fail("The declaration does not end", position);
}

/** Splits the name of an element from what follows it. */
function elementName(body: string, position: TextPosition): readonly [name: string, rest: string] {
  const [, name = "", rest = ""] = /^(\S*)([^]*)$/.exec(body) ?? [];
  return isName(name)
    ? [name, rest.trim()]
    : fail(`Expected the name of an element, found "${excerpt(name)}"`, position);
}

function readElement(
  state: ReadState,
  body: string,
  comment: string,
  position: TextPosition,
): void {
  const [name, text] = elementName(body, position);
  if (text === "") {
    fail(`Element ${name} has no content model`, position);
  }
  const model = readContentModel(text);
  if (model === undefined) {
    return fail(`The content model of ${name} cannot be read: "${excerpt(text)}"`, position);
  }
  if (state.elements.has(name)) {
    fail(`Element ${name} is declared twice`, position);
  }
  state.elements.set(name, { name, model, documentation: documentation(comment), position });
}

/** Reads one declaration, given what is between `<!` and `>`. */
async function readDeclaration(
  state: ReadState,
  text: string,
  comment: string,
  position: TextPosition,
  open: OpenEntities,
): Promise<void> {
  const kind = /^\w*/.exec(text)?.[0] ?? "";
  if (kind === "NOTATION") {
    return;
  }
  if (kind !== "ELEMENT" && kind !== "ATTLIST" && kind !== "ENTITY") {
    fail(`Unknown declaration <!${kind}`, position);
  }
  const body = (await expand(state, text.slice(kind.length), position, open)).trim();
  if (kind === "ENTITY") {
    await readEntity(state, body, position, open);
  } else if (kind === "ELEMENT") {
    readElement(state, body, comment, position);
  } else {
    const [name, attributes] = elementName(body, position);
    readAttributes(state, name, attributes, position);
  }
}

/** Reads all that is in a file or in the text of an entity. */
export async function readDeclarations(
  state: ReadState,
  source: DtdText,
  open: OpenEntities,
): Promise<void> {
  const { text } = source;
  const sections: TextPosition[] = [];
  /** The comment directly before what comes next. */
  let comment = "";
  /** Where the last declaration ends: a comment on the same line is about that one. */
  let lastEnd = -1;
  let at = 0;
  while (true) {
    SPACE.lastIndex = at;
    SPACE.exec(text);
    at = SPACE.lastIndex;
    if (at >= text.length) {
      break;
    }
    const position: TextPosition = { source, offset: at };
    if (text.startsWith("<!--", at)) {
      const end = find("-->", at + 4, position);
      const follows = lastEnd !== -1 && !text.slice(lastEnd, at).includes("\n");
      comment = follows ? "" : text.slice(at + 4, end);
      at = end + 3;
      continue;
    }
    const before = comment;
    comment = "";
    REFERENCE.lastIndex = at;
    const name = REFERENCE.exec(text)?.[1];
    if (name !== undefined) {
      const entity = await entityText(state, name, position, open);
      await readDeclarations(state, entity, [...open, name]);
      at += name.length + 2;
    } else if (text.startsWith("<?", at)) {
      at = find("?>", at + 2, position) + 2;
    } else if (text.startsWith("]]>", at)) {
      if (sections.pop() === undefined) {
        fail("Unexpected ]]>", position);
      }
      at += 3;
    } else if (text.startsWith("<![", at)) {
      const start = find("[", at + 3, position);
      const keyword = (await expand(state, text.slice(at + 3, start), position, open)).trim();
      if (keyword === "INCLUDE") {
        sections.push(position);
        at = start + 1;
      } else if (keyword === "IGNORE") {
        at = skipIgnored(start + 1, position);
      } else {
        fail(`Expected INCLUDE or IGNORE, found "${excerpt(keyword)}"`, position);
      }
    } else if (text.startsWith("<!", at)) {
      const end = declarationEnd(at + 2, position);
      await readDeclaration(state, text.slice(at + 2, end), before, position, open);
      at = end + 1;
      lastEnd = at;
    } else {
      fail(`Expected a declaration, found "${excerpt(text.slice(at, at + 100))}"`, position);
    }
  }
  const unclosed = sections.at(-1);
  if (unclosed !== undefined) {
    fail("No ]]> found", unclosed);
  }
}

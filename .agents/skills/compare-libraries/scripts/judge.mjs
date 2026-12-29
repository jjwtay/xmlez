/** Judges what a library made of a document, with a parser that none of the libraries uses. */
import { SaxesParser } from "saxes";

const XSI = "http://www.w3.org/2001/XMLSchema-instance";

/** Values that mean the same are written the same: `1.50` and `1.5`, `true` and `1`. */
function normal(text) {
  const value = text.trim();
  if (value === "true" || value === "false") {
    return value === "true" ? "1" : "0";
  }
  // By its digits, since a number would round the long ones.
  const [, sign, whole, fraction = ""] = /^([+-]?)0*(\d+)(?:\.(\d*))?$/.exec(value) ?? [];
  if (whole !== undefined) {
    const decimals = fraction.replace(/0+$/, "");
    const digits = decimals === "" ? whole : `${whole}.${decimals}`;
    return sign === "-" && digits !== "0" ? `-${digits}` : digits;
  }
  if (/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
    const time = new Date(value);
    return Number.isNaN(time.getTime()) ? value : time.toISOString();
  }
  return value;
}

/** The elements of a document, with full names and without what has no meaning. */
export function treeOf(xml) {
  const root = { children: [] };
  const open = [root];
  const parser = new SaxesParser({ xmlns: true });
  parser.on("error", (error) => {
    throw error;
  });
  parser.on("opentag", (tag) => {
    const attributes = Object.values(tag.attributes)
      .filter(({ prefix, name, uri, local }) => {
        const isDeclaration = prefix === "xmlns" || name === "xmlns";
        return !isDeclaration && !(uri === XSI && /schemaLocation/i.test(local));
      })
      .map(({ uri, local, value }) => {
        const isType = uri === XSI && local === "type";
        const [prefix, type] = value.includes(":") ? value.trim().split(":") : ["", value.trim()];
        const text = isType ? `{${parser.resolve(prefix) ?? ""}}${type}` : normal(value);
        return [`{${uri}}${local}`, text];
      })
      .toSorted(([a], [b]) => (a < b ? -1 : 1));
    const element = { name: `{${tag.uri}}${tag.local}`, attributes, children: [] };
    open.at(-1).children.push(element);
    open.push(element);
  });
  const addText = (text) => {
    const { children } = open.at(-1);
    if (typeof children.at(-1) === "string") {
      children[children.length - 1] += text;
    } else {
      children.push(text);
    }
  };
  parser.on("text", addText);
  parser.on("cdata", addText);
  parser.on("closetag", () => {
    const element = open.pop();
    const isMixed = element.children.some((child) => typeof child !== "string");
    element.children = element.children
      .filter((child) => typeof child !== "string" || child.trim() !== "")
      .map((child) => {
        if (typeof child !== "string") {
          return child;
        }
        return isMixed ? child.replace(/\s+/g, " ").trim() : normal(child);
      });
  });
  parser.write(xml).close();
  // Not the white space around it.
  return root.children.find((child) => typeof child !== "string");
}

/** The first difference between two trees, or undefined. */
function differenceOf(before, after, path = "") {
  if (typeof before === "string" || typeof after === "string") {
    return before === after ? undefined : `${path}: ${textOf(before)} became ${textOf(after)}`;
  }
  const here = `${path}/${before.name.replace(/^\{.*\}/, "")}`;
  if (before.name !== after.name) {
    return `${here}: became ${after.name}`;
  }
  const [old, now] = [before, after].map(({ attributes }) => JSON.stringify(attributes));
  if (old !== now) {
    return `${here}: attributes ${old} became ${now}`;
  }
  const length = Math.max(before.children.length, after.children.length);
  for (let index = 0; index < length; index += 1) {
    const [child, other] = [before.children[index], after.children[index]];
    if (child === undefined || other === undefined) {
      return `${here}: ${child === undefined ? "added" : "lost"} ${textOf(child ?? other)}`;
    }
    const found = differenceOf(child, other, here);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

function textOf(node) {
  return typeof node === "string" ? JSON.stringify(node) : `<${node.name}>`;
}

/** What is not the same in the document that was written, or undefined. */
export function changeOf(xml, written) {
  let after;
  try {
    after = treeOf(written);
  } catch (error) {
    return `not well-formed: ${error.message.split("\n")[0]}`;
  }
  return after === undefined ? "nothing was written" : differenceOf(treeOf(xml), after);
}

function valuesOf(element, values = new Set()) {
  for (const [name, value] of element.attributes) {
    if (!name.startsWith(`{${XSI}}`)) {
      values.add(value);
    }
  }
  for (const child of element.children) {
    if (typeof child === "string") {
      values.add(child);
    } else {
      valuesOf(child, values);
    }
  }
  return values;
}

const PLAIN = new Set([null, ...[Object, Array, Date, Map, Set].map((type) => type.prototype)]);

/**
 * Whether there is an instance of a class in a value. `structuredClone` does not fail
 * for one: it gives a plain object, which says nothing about the library.
 */
export function hasClass(value, seen = new Set()) {
  if (typeof value !== "object" || value === null || seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (!PLAIN.has(Object.getPrototypeOf(value))) {
    return true;
  }
  const isCollection = value instanceof Map || value instanceof Set;
  const members = isCollection ? [...value.entries()].flat() : Object.values(value);
  return members.some((member) => hasClass(member, seen));
}

/** Every text, number and so on in an object, also in a Map or a Date. */
function collect(value, texts, seen = new Set()) {
  if (value instanceof Date) {
    texts.add(value.toISOString());
  } else if (typeof value === "object" && value !== null) {
    if (!seen.has(value)) {
      seen.add(value);
      const members = value instanceof Map ? [...value.values()] : Object.values(value);
      members.forEach((member) => collect(member, texts, seen));
    }
  } else if (value !== undefined && value !== null && typeof value !== "function") {
    texts.add(normal(String(value).replace(/\s+/g, " ")));
  }
  return texts;
}

/** A value of the document that is not in the object that was read, or undefined. */
export function missingFrom(xml, object) {
  const texts = collect(object, new Set());
  const isThere = (value) =>
    texts.has(value) || value.split(/\s+/).every((item) => texts.has(normal(item)));
  return [...valuesOf(treeOf(xml))].find((value) => value !== "" && !isThere(value));
}

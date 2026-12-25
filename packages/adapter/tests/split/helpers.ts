/** Helpers for the tests of `splitXml`: roles by name, and joining documents again. */

import { splitXml, type SplitXmlOptions, type XmlInput, type XmlSlice } from "@xmlez/adapter";

type RoleOf = SplitXmlOptions["roleOf"];

/** Roles by the resolved name; what is not listed is kept. */
export function roles(enter: readonly string[], parts: readonly string[]): RoleOf {
  return ({ name }) => (enter.includes(name) ? "enter" : parts.includes(name) ? "part" : "keep");
}

export async function split(
  input: XmlInput,
  roleOf: RoleOf,
  options: Omit<SplitXmlOptions, "roleOf"> = {},
): Promise<XmlSlice[]> {
  const slices: XmlSlice[] = [];
  for await (const slice of splitXml(input, { roleOf, ...options })) {
    slices.push(slice);
  }
  return slices;
}

/** The documents until the end or an error, and the message of the error. */
export async function attempt(
  input: XmlInput,
  roleOf: RoleOf,
  options: Omit<SplitXmlOptions, "roleOf"> = {},
): Promise<{ readonly slices: readonly XmlSlice[]; readonly error: string | undefined }> {
  const slices: XmlSlice[] = [];
  try {
    for await (const slice of splitXml(input, { roleOf, ...options })) {
      slices.push(slice);
    }
  } catch (error) {
    return { slices, error: String(error) };
  }
  return { slices, error: undefined };
}

/** `text` in chunks of `size` characters. */
export function chunks(text: string, size: number): string[] {
  return Array.from({ length: Math.ceil(text.length / size) }, (_, index) =>
    text.slice(index * size, (index + 1) * size),
  );
}

/** What is new in each document, for a source without prefixes: no repeated start, no added end tags. */
export function newContent(slices: readonly XmlSlice[]): string[] {
  return slices.map(({ xml, bodyIndex }, index) => {
    const added = (slices[index + 1]?.continued ?? [])
      .map(({ name }) => `</${name}>`)
      .toReversed()
      .join("");
    if (!xml.endsWith(added)) {
      throw new Error(`${xml} does not end with ${added}`);
    }
    return xml.slice(bodyIndex, xml.length - added.length);
  });
}

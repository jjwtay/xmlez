/** Converts DTDs that are written in the tests. */

import { DtdError, dtdToXsd, type DtdToXsdOptions, type DtdToXsdResult } from "@xmlez/dtd";

export type Files = Readonly<Record<string, string>>;

/** Converts `main.dtd`: the text itself, or one of the files. */
export function convert(
  dtd: string | Files,
  options: Omit<DtdToXsdOptions, "load"> = {},
): Promise<DtdToXsdResult> {
  const files: Files = typeof dtd === "string" ? { "main.dtd": dtd } : dtd;
  return dtdToXsd("main.dtd", {
    ...options,
    load: (location) => {
      const text = files[location];
      if (text === undefined) {
        throw new Error("no such file");
      }
      return text;
    },
  });
}

/** What is in the `xs:schema` element of the first document, without its indentation. */
export async function schemaOf(
  dtd: string | Files,
  options: Omit<DtdToXsdOptions, "load"> = {},
): Promise<string> {
  const xml = (await convert(dtd, options)).documents[0]?.xml ?? "";
  return (/<xs:schema[^>]*>\n([^]*)<\/xs:schema>/.exec(xml)?.[1] ?? "").replaceAll(/^ {2}/gm, "");
}

/** The error of a DTD that cannot be read. */
export async function errorOf(
  dtd: string | Files,
  options: Omit<DtdToXsdOptions, "load"> = {},
): Promise<DtdError> {
  try {
    await convert(dtd, options);
  } catch (error) {
    if (error instanceof DtdError) {
      return error;
    }
    throw error;
  }
  throw new Error("The DTD was read");
}

export async function warningsOf(dtd: string | Files): Promise<readonly string[]> {
  return (await convert(dtd)).diagnostics.map(({ message }) => message);
}

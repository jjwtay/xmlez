/** Helpers for the tests of what the adapter reads. */

import { XmlParseError } from "@xmlez/adapter";
import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";

/** The text of the root element `a` of `xml`, which has no elements in it. */
export function textOf(xml: string): string {
  const [root] = fastXmlParserAdapter.parse(xml);
  const nodes: unknown = root["a"];
  if (!Array.isArray(nodes)) throw new Error(`The root is not a: ${Object.keys(root).join()}`);
  return nodes.map((node: Readonly<Record<string, unknown>>) => String(node["#text"])).join("");
}

/** The message of what `parse` throws for `xml`. */
export function errorOf(xml: string): string {
  try {
    fastXmlParserAdapter.parse(xml);
  } catch (error) {
    if (error instanceof XmlParseError) return error.message;
    throw error;
  }
  throw new Error(`Read without an error: ${xml.slice(0, 100)}`);
}

/** The shortest of some runs, which other work on the computer disturbs least. */
function millisecondsFor(xml: string): number {
  let shortest = Infinity;
  for (let run = 0; run < 3; run++) {
    const start = performance.now();
    try {
      fastXmlParserAdapter.parse(xml);
    } catch (error) {
      if (!(error instanceof XmlParseError)) throw error;
    }
    shortest = Math.min(shortest, performance.now() - start);
  }
  return shortest;
}

/** How many times as long a document of 16 times the size takes: about 16, or 256 when quadratic. */
export function growth(document: (k: number) => string): number {
  millisecondsFor(document(1));
  return millisecondsFor(document(16)) / Math.max(millisecondsFor(document(1)), 1);
}

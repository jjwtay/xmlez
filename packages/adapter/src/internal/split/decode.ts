/** Decodes chunks of bytes, by the byte order mark or the XML declaration. */

import type { XmlChunk } from "../../types.js";
import { XmlParseError } from "../errors.js";

/** What every supported platform has, without the types of browsers. */
declare const TextDecoder: new (label: string) => {
  decode(input?: Uint8Array, options?: { readonly stream?: boolean }): string;
};

/** How far the encoding is looked for: a declaration is never this long. */
const DECLARATION_SIZE = 1024;

/** The encoding of a source by its first bytes. */
function encodingOf(head: Uint8Array): string {
  const [first = 1, second = 1, third] = head;
  if (first === 0xef && second === 0xbb && third === 0xbf) {
    return "utf-8";
  }
  if ((first === 0xff && second === 0xfe) || (first === 0x3c && second === 0)) {
    return "utf-16le";
  }
  if ((first === 0xfe && second === 0xff) || (first === 0 && second === 0x3c)) {
    return "utf-16be";
  }
  const text = String.fromCharCode(...head.subarray(0, DECLARATION_SIZE));
  const declared = /^<\?xml\s[^>]*?\sencoding\s*=\s*["']([^"']*)["']/.exec(text)?.[1] ?? "utf-8";
  // The declaration could be read, so it is not in UTF-16, whatever it says.
  return /^utf-?16/i.test(declared) ? "utf-8" : declared;
}

/** Whether the encoding can be found, or there is none to wait for. */
function hasDeclaration(head: Uint8Array): boolean {
  const text = String.fromCharCode(...head.subarray(0, DECLARATION_SIZE));
  return (
    head.length >= DECLARATION_SIZE ||
    (text.length >= 5 && !text.startsWith("<?xml")) ||
    text.includes(">")
  );
}

function createDecoder(encoding: string): InstanceType<typeof TextDecoder> {
  try {
    return new TextDecoder(encoding);
  } catch (cause) {
    throw new XmlParseError(`the encoding ${JSON.stringify(encoding)} is not known`, { cause });
  }
}

/** Turns chunks into text. A character can be in two of them. */
export interface ChunkDecoder {
  /** The text of a chunk, as far as it is complete. */
  push(chunk: XmlChunk): string;
  /** The text that is left. */
  end(): string;
}

export function createChunkDecoder(): ChunkDecoder {
  let head = new Uint8Array();
  let decoder: InstanceType<typeof TextDecoder> | undefined;
  const begin = (): string => {
    decoder = createDecoder(encodingOf(head));
    return decoder.decode(head, { stream: true });
  };
  return {
    push(chunk) {
      if (typeof chunk === "string") {
        // Bytes that wait for the rest of the declaration come first.
        return (decoder === undefined && head.length > 0 ? begin() : "") + chunk;
      }
      if (decoder !== undefined) {
        return decoder.decode(chunk, { stream: true });
      }
      const joined = new Uint8Array(head.length + chunk.length);
      joined.set(head);
      joined.set(chunk, head.length);
      head = joined;
      return hasDeclaration(head) ? begin() : "";
    },
    end() {
      const text = decoder === undefined && head.length > 0 ? begin() : "";
      return text + (decoder?.decode() ?? "");
    },
  };
}

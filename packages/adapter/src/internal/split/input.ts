/** Reads the chunks of what `splitXml` is given. */

import type { XmlChunk, XmlInput, XmlStream } from "../../types.js";

/** Reads a stream with a reader, since not every browser can iterate over one. */
async function* chunksOfStream(stream: XmlStream): AsyncGenerator<XmlChunk, void, undefined> {
  const reader = stream.getReader();
  let isDone = false;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) {
        isDone = true;
        return;
      }
      yield result.value;
    }
  } finally {
    if (!isDone) {
      // The caller stopped, or gets another error, which this one must not replace.
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}

export function chunksOf(input: XmlInput): AsyncIterable<XmlChunk> | Iterable<XmlChunk> {
  if (typeof input === "string") {
    return [input];
  }
  return "getReader" in input ? chunksOfStream(input) : input;
}

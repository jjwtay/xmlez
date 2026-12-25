/** What `splitXml` reads from: strings, bytes, iterables and streams. */

import { fileURLToPath } from "node:url";

import { rolldown } from "rolldown";
import { describe, expect, it, vi } from "vitest";

import { splitXml, XmlParseError, type XmlChunk, type XmlInput } from "@xmlez/adapter";

import { attempt, roles, split } from "./helpers.js";

const C = roles(["c"], ["p"]);
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

function utf16(text: string, littleEndian: boolean): Uint8Array {
  const view = new DataView(new ArrayBuffer(text.length * 2));
  [...text].forEach((c, index) => view.setUint16(index * 2, c.charCodeAt(0), littleEndian));
  return new Uint8Array(view.buffer);
}

function bytes(data: Uint8Array, size: number): Uint8Array[] {
  return Array.from({ length: Math.ceil(data.length / size) }, (_, index) =>
    data.slice(index * size, (index + 1) * size),
  );
}

async function read(input: XmlInput): Promise<string> {
  return (await split(input, C)).map(({ xml }) => xml).join("");
}

const declared = (encoding: string): string =>
  `<?xml version="1.0" encoding="${encoding}"?><c>é</c>`;

/** A stream like that of browsers that cannot iterate over one. */
function stream(
  parts: readonly XmlChunk[],
  cancel: (reason: unknown) => void,
): ReadableStream<XmlChunk> {
  const left = [...parts];
  const source = new ReadableStream<XmlChunk>(
    {
      pull: (controller) => {
        const next = left.shift();
        if (next === undefined) {
          controller.close();
        } else {
          controller.enqueue(next);
        }
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  Object.defineProperty(source, Symbol.asyncIterator, { value: undefined });
  return source;
}

async function bundle(code: string): Promise<string> {
  const build = await rolldown({
    input: "\0entry.js",
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    resolve: { conditionNames: ["@xmlez/source"] },
    plugins: [
      {
        name: "entry",
        resolveId: (id) => (id === "\0entry.js" ? id : null),
        load: (id) => (id === "\0entry.js" ? code : null),
      },
    ],
  });
  try {
    return (await build.generate({})).output[0].code;
  } finally {
    await build.close();
  }
}

describe("bytes", () => {
  const text = "<c>é€𝄞</c>";

  it.each([
    ["UTF-8", utf8(text), text],
    ["UTF-8 with a byte order mark", utf8(`\uFEFF${text}`), text],
    ["UTF-16, little endian", utf16("\uFEFF<c>é</c>", true), "<c>é</c>"],
    ["UTF-16, big endian", utf16("\uFEFF<c>é</c>", false), "<c>é</c>"],
    ["UTF-16 without a mark", utf16(declared("UTF-16"), true), declared("UTF-16")],
    ["UTF-16 without a mark, big endian", utf16(declared("UTF-16"), false), declared("UTF-16")],
    ["a declared encoding", latin1(declared("ISO-8859-1")), declared("ISO-8859-1")],
    [
      "a declared encoding in single quotes",
      latin1("<?xml version='1.0' encoding = 'latin1' ?><c>é</c>"),
      "<?xml version='1.0' encoding = 'latin1' ?><c>é</c>",
    ],
    ["UTF-16 declared in UTF-8", utf8(declared("UTF-16")), declared("UTF-16")],
    [
      "a mark that the declaration contradicts",
      utf8(`\uFEFF${declared("latin1")}`),
      declared("latin1"),
    ],
    [
      "another instruction first",
      utf8('<?xml-s encoding="latin1"?><c>é</c>'),
      '<?xml-s encoding="latin1"?><c>é</c>',
    ],
    ["less than four bytes", utf8("<c/>"), "<c/>"],
  ])("%s, with any chunks", async (_, data, expected) => {
    for (const size of [1, 3, data.length]) {
      expect(await read(bytes(data, size))).toBe(expected);
    }
  });

  it("stay before a string that follows, also when the encoding is not known yet", async () => {
    expect(await read([utf8("<c"), "><p/>", utf8("</c>")])).toBe("<c><p/></c>");
    expect(await read([utf8('<?xml version="1.0"'), "?><c/>"])).toBe('<?xml version="1.0"?><c/>');
  });

  it("are an error with an encoding that is not known", async () => {
    await expect(read([utf8(declared("x-none"))])).rejects.toThrow(XmlParseError);
  });

  it("are an error when there are none", async () => {
    await expect(read([new Uint8Array()])).rejects.toThrow(XmlParseError);
  });
});

describe("sources", () => {
  const PARTS = ["<c><p/>", "<p/>", "<p/></c>"];

  it("reads strings, iterables, async iterables and streams", async () => {
    const cancel = vi.fn<(reason: unknown) => void>();
    const source = stream([utf8("<c><p/>"), "<p/>", utf8("<p/></c>")], cancel);
    const inputs: XmlInput[] = [
      PARTS.join(""),
      PARTS,
      (async function* () {
        yield* PARTS;
      })(),
      source,
    ];
    for (const input of inputs) {
      expect(await read(input)).toBe("<c><p/><p/><p/></c>");
    }
    expect(source.locked).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("cancels a stream when the caller stops, and after an error", async () => {
    const cancel = vi.fn<(reason: unknown) => void>();
    const stopped = stream(PARTS, cancel);
    for await (const _ of splitXml(stopped, { roleOf: C, batchSize: 1 })) {
      break;
    }
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stopped.locked).toBe(false);

    const wrong = await attempt(stream(["<c>", "</p>", "</c>"], cancel), C);
    expect(wrong.error).toMatch(/^XmlParseError/);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("gives the error after which a stream was cancelled, also when that fails", async () => {
    const source = stream(["</p>", "<c/>"], () => {
      throw new Error("cannot cancel");
    });
    expect((await attempt(source, C)).error).toMatch(/^XmlParseError/);
  });

  it("passes on an error of the source", async () => {
    const source = new ReadableStream<string>({
      pull: (controller) => controller.error(new Error("offline")),
    });
    expect((await attempt(source, C)).error).toBe("Error: offline");
  });

  it("ends an iterable when the caller stops", async () => {
    const ended = vi.fn<() => void>();
    const source = (async function* () {
      try {
        yield* PARTS;
      } finally {
        ended();
      }
    })();
    for await (const _ of splitXml(source, { roleOf: C, batchSize: 1 })) {
      break;
    }
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("reads one long line in a time that grows with its length", async () => {
    // Looking through the rest of the line for each tag would take minutes.
    const count = 1_000_000;
    const slices = await split(`<c>${"<p/>".repeat(count)}</c>`, C);
    expect(slices.at(-1)?.line).toBe(1);
    expect(slices.at(-1)?.continued[0]?.before.get("p")).toBeGreaterThan(count - 70_000);
  });

  it("gives documents of one long string as they are asked for", async () => {
    const roleOf = vi.fn<typeof C>(C);
    const documents = splitXml([`<c>${"<p/>".repeat(1000)}</c>`], { roleOf, batchSize: 1 });
    await documents.next();
    await documents.next();
    expect(roleOf.mock.calls.length).toBeLessThan(5);
    await documents.return();
  });
});

describe("a bundle", () => {
  it("does not have the function when it is not used", async () => {
    const used = await bundle('export { splitXml } from "@xmlez/adapter";');
    const unused = await bundle('export { serializeXml } from "@xmlez/adapter";');
    expect(used).toContain("maxDocumentSize");
    expect(unused).not.toMatch(/maxDocumentSize|roleOf|TextDecoder|DOCTYPE/);
  });
});

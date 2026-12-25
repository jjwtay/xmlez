import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { dtdToXsd, runCli, type CliIo } from "@xmlez/dtd";

const TEMP_ROOT: string = path.join(path.dirname(fileURLToPath(import.meta.url)), ".tmp");

const DTD = `<!ELEMENT note (#PCDATA)>
<!ATTLIST note xmlns:xlink CDATA #FIXED "http://www.w3.org/1999/xlink" xlink:href CDATA #IMPLIED>`;

async function project(files: Readonly<Record<string, string>>): Promise<string> {
  await mkdir(TEMP_ROOT, { recursive: true });
  const dir = await mkdtemp(path.join(TEMP_ROOT, "project-"));
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(dir, name), text);
  }
  return dir;
}

async function run(
  cwd: string,
  args: readonly string[],
  readUrl?: CliIo["readUrl"],
): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(args, {
    cwd,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
    ...(readUrl === undefined ? {} : { readUrl }),
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

describe("runCli", () => {
  it("writes the documents next to each other, named after the output", async () => {
    const dir = await project({ "note.dtd": DTD });
    expect(await run(dir, ["note.dtd", "-o", "schemas/n.xsd"])).toEqual({
      code: 0,
      out: `Wrote ${path.join("schemas", "n.xsd")}\nWrote ${path.join("schemas", "n.xlink.xsd")}`,
      err: "",
    });
    const { documents } = await dtdToXsd("note.dtd", { load: () => DTD, name: "n" });
    for (const { location, xml } of documents) {
      expect(await readFile(path.join(dir, "schemas", location), "utf8")).toBe(xml);
    }
  });

  it("checks whether all documents are up to date", async () => {
    const dir = await project({ "note.dtd": DTD });
    const check = ["note.dtd", "--out", "n.xsd", "--check"];
    expect(await run(dir, check)).toEqual({
      code: 1,
      out: "",
      err: "n.xsd, n.xlink.xsd: out of date. Run dtd-to-xsd without --check to update.",
    });
    expect(await readdir(dir)).toEqual(["note.dtd"]);
    await run(dir, check.slice(0, -1));
    expect(await run(dir, check)).toEqual({ code: 0, out: "n.xsd is up to date", err: "" });
    await writeFile(path.join(dir, "n.xlink.xsd"), "");
    expect((await run(dir, check)).err).toMatch(/^n\.xlink\.xsd: out of date/);
  });

  it("takes namespaces", async () => {
    const dir = await project({ "a.dtd": "<!ELEMENT a (p:b)><!ELEMENT p:b EMPTY>" });
    const args = ["a.dtd", "-o", "a.xsd", "--namespace", "urn:a", "--prefix", "p=urn:p?x=1"];
    expect((await run(dir, args)).code).toBe(0);
    expect(await readFile(path.join(dir, "a.xsd"), "utf8")).toContain('targetNamespace="urn:a"');
    expect(await readFile(path.join(dir, "a.p.xsd"), "utf8")).toContain(
      'targetNamespace="urn:p?x=1"',
    );
  });

  it("prints warnings, which are errors with --strict", async () => {
    const dir = await project({ "a.dtd": "<!ELEMENT a (b)>" });
    const warning =
      "a.dtd: warning: Element b is used, but not declared: it can have any content\nFound 1 warning.";
    expect(await run(dir, ["a.dtd", "-o", "a.xsd", "--strict"])).toEqual({
      code: 1,
      out: "",
      err: warning,
    });
    expect(await readdir(dir)).toEqual(["a.dtd"]);
    expect(await run(dir, ["a.dtd", "-o", "a.xsd"])).toEqual({
      code: 0,
      out: "Wrote a.xsd",
      err: warning,
    });
  });

  it("reads URLs", async () => {
    const dir = await project({});
    const urls: string[] = [];
    const result = await run(dir, ["http://example.com/a.dtd", "-o", "a.xsd"], async (url) => {
      urls.push(url);
      return url.endsWith(".dtd") ? '<!ENTITY % m SYSTEM "m.mod">%m;' : "<!ELEMENT a EMPTY>";
    });
    expect(result.code).toBe(0);
    expect(urls).toEqual(["http://example.com/a.dtd", "http://example.com/m.mod"]);
  });

  it("downloads a file at a URL that a local DTD refers to, when it is used", async () => {
    const dir = await project({
      "a.dtd": `<!ENTITY % shared SYSTEM "https://example.com/shared.mod">
<!ENTITY % unused SYSTEM "https://example.com/unused.mod">
%shared;`,
    });
    const urls: string[] = [];
    const result = await run(dir, ["a.dtd", "-o", "a.xsd"], async (url) => {
      urls.push(url);
      return "<!ELEMENT a EMPTY>";
    });
    expect(result).toEqual({ code: 0, out: "Wrote a.xsd", err: "" });
    expect(urls).toEqual(["https://example.com/shared.mod"]);
    expect(await readFile(path.join(dir, "a.xsd"), "utf8")).toContain('<xs:element name="a">');
  });

  it("prints what cannot be read, with a path that can be opened", async () => {
    const dir = await project({ "a.dtd": "\n<!ELEMENT a>" });
    expect(await run(dir, ["a.dtd", "-o", "a.xsd"])).toEqual({
      code: 1,
      out: "",
      err: `dtd-to-xsd: Element a has no content model (${path.join(dir, "a.dtd")}, line 2, column 1)`,
    });
    const missing = await run(dir, ["b.dtd", "-o", "a.xsd"]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain("dtd-to-xsd: Could not load ");
  });

  it("explains its use", async () => {
    const dir = await project({});
    expect((await run(dir, ["--help"])).out).toContain("Usage: dtd-to-xsd [options] <dtd>");
    expect((await run(dir, ["-v"])).out).toMatch(/^\d+\.\d+\.\d+/);
    for (const [args, message] of [
      [["a.dtd"], "--out is required"],
      [["-o", "a.xsd"], "Pass one DTD file or URL"],
      [["a.dtd", "b.dtd", "-o", "a.xsd"], "Pass one DTD file or URL"],
      [["a.dtd", "-o", "a.ts"], "--out must end in .xsd, got 'a.ts'"],
      [["a.dtd", "-o", "a.xsd", "--prefix", "p"], "--prefix must be <prefix>=<namespace>, got 'p'"],
      [["--nope"], "'--nope'"],
    ] as const) {
      const { code, err } = await run(dir, args);
      expect(code).toBe(2);
      expect(err).toContain(message);
      expect(err).toContain("Run dtd-to-xsd --help for usage.");
    }
  });
});

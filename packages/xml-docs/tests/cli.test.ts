import { readFile, stat } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { generate, runCli, type CliIo } from "@xmlez/xml-docs";

import { createTestProject, type TestProject } from "./helpers.js";

const SOURCE = `
/** @xmlRoot note */
export interface Note {
  /** @xmlAttribute */
  id: string;
  body: string;
}
`;

interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function run(project: TestProject, args: readonly string[]): Promise<Run> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const io: CliIo = {
    cwd: project.dir,
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
  };
  const code = await runCli(args, io);
  return { code, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
}

async function noteProject(extra: Readonly<Record<string, string>> = {}): Promise<TestProject> {
  return createTestProject({ "note.ts": SOURCE, ...extra });
}

function expectedCode(project: TestProject, outFile = "note.xml.ts"): string {
  return generate({ files: [project.file("note.ts")], outFile: project.file(outFile) }).code;
}

describe("runCli", () => {
  it("prints usage for --help", async () => {
    const result = await run(await noteProject(), ["--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^Usage: xml-docs \[options\] \[files\.\.\.\]/);
    expect(result.stdout).toContain("--out <file>");
  });

  it("prints the package version for --version", async () => {
    const manifest: unknown = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    );
    const result = await run(await noteProject(), ["-v"]);
    expect(result.code).toBe(0);
    expect(manifest).toMatchObject({ version: result.stdout });
  });

  it.each([
    [["note.ts"], "--out is required"],
    [["--out", "x.ts"], "No input: pass files or --project"],
    [["--bogus"], "Unknown option '--bogus'"],
    [["-o", "x.ts", "--import-extension", ".mjs", "note.ts"], "--import-extension must be"],
  ])("rejects %j", async (args, message) => {
    const result = await run(await noteProject(), args);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(message);
    expect(result.stderr).toContain("Run xml-docs --help for usage.");
  });

  it("writes the generated module, resolving paths against cwd", async () => {
    const project = await noteProject();
    const result = await run(project, ["note.ts", "--out", "generated/note.xml.ts"]);
    expect(result).toEqual({ code: 0, stdout: "Wrote generated/note.xml.ts", stderr: "" });
    expect(await readFile(project.file("generated/note.xml.ts"), "utf8")).toBe(
      expectedCode(project, "generated/note.xml.ts"),
    );
  });

  it("prints paths outside cwd as absolute paths", async () => {
    const project = await noteProject({ "sub/.keep": "" });
    const stdout: string[] = [];
    const code = await runCli(["../note.ts", "-o", "../out.xml.ts"], {
      cwd: project.file("sub"),
      stdout: (line) => stdout.push(line),
      stderr: () => undefined,
    });
    expect(code).toBe(0);
    expect(stdout).toEqual([`Wrote ${project.file("out.xml.ts")}`]);
  });

  it("uses a tsconfig's files when only --project is given", async () => {
    const project = await noteProject({
      "tsconfig.json": JSON.stringify({ files: ["note.ts"] }),
    });
    const result = await run(project, ["-p", "tsconfig.json", "-o", "note.xml.ts"]);
    expect(result.code).toBe(0);
    expect(await readFile(project.file("note.xml.ts"), "utf8")).toBe(expectedCode(project));
  });

  it("passes adapter module and import extension through", async () => {
    const project = await noteProject();
    await run(project, [
      "note.ts",
      "-o",
      "note.xml.ts",
      "--adapter-module",
      "my-adapter",
      "--import-extension",
      "none",
    ]);
    const code = await readFile(project.file("note.xml.ts"), "utf8");
    expect(code).toContain(`from "my-adapter";`);
    expect(code).toContain(`from "./note";`);
  });

  it("prints diagnostics relative to cwd and writes nothing", async () => {
    const project = await noteProject({
      "bad.ts": `/** @xmlRoot */\nexport interface Bad {\n  /** @xmlBogus */ a: string;\n}\n`,
    });
    const result = await run(project, ["bad.ts", "-o", "bad.xml.ts"]);
    expect(result).toEqual({
      code: 1,
      stdout: "",
      stderr: "bad.ts:3:3 - error: Unknown tag @xmlBogus\nFound 1 error.",
    });
    await expect(stat(project.file("bad.xml.ts"))).rejects.toThrow();
  });

  describe("--check", () => {
    it("succeeds when the output is up to date", async () => {
      const project = await noteProject();
      await project.write("note.xml.ts", expectedCode(project));
      const result = await run(project, ["note.ts", "-o", "note.xml.ts", "--check"]);
      expect(result).toEqual({ code: 0, stdout: "note.xml.ts is up to date", stderr: "" });
    });

    it.each([
      ["stale", "// old"],
      ["missing", undefined],
    ])("fails without writing when the output is %s", async (_label, existing) => {
      const project = await noteProject();
      if (existing !== undefined) {
        await project.write("note.xml.ts", existing);
      }
      const result = await run(project, ["note.ts", "-o", "note.xml.ts", "--check"]);
      expect(result.code).toBe(1);
      expect(result.stderr).toBe(
        "note.xml.ts is out of date. Run xml-docs without --check to update it.",
      );
      if (existing === undefined) {
        await expect(stat(project.file("note.xml.ts"))).rejects.toThrow();
      } else {
        expect(await readFile(project.file("note.xml.ts"), "utf8")).toBe(existing);
      }
    });
  });
});

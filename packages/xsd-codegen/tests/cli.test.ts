import { readFile } from "node:fs/promises";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { XSD_NAMESPACE } from "@xmlez/xsd";
import { describe, expect, it } from "vitest";

import { generateTypesFromXsd, runCli, type CliIo, type CodegenStyle } from "@xmlez/xsd-codegen";

import { createTestProject, type TestProject } from "./helpers.js";

const NOTE_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:include schemaLocation="parts/types.xsd"/>
  <xs:element name="note" type="Note"/>
</xs:schema>`;

const TYPES_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:complexType name="Note">
    <xs:sequence><xs:element name="body" type="xs:string"/></xs:sequence>
    <xs:attribute name="id" type="xs:string" use="required"/>
    <xs:attribute name="priority" type="xs:positiveInteger"/>
  </xs:complexType>
</xs:schema>`;

const BROKEN_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:element name="a" type="Missing"/>
</xs:schema>`;

interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function run(
  project: TestProject,
  args: readonly string[],
  readUrl?: CliIo["readUrl"],
): Promise<Run> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await runCli(args, {
    cwd: project.dir,
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
    ...(readUrl === undefined ? {} : { readUrl }),
  });
  return { code, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
}

async function noteProject(): Promise<TestProject> {
  return createTestProject({
    "schemas/note.xsd": NOTE_XSD,
    "schemas/parts/types.xsd": TYPES_XSD,
    "broken.xsd": BROKEN_XSD,
  });
}

async function expectedCode(
  project: TestProject,
  style: CodegenStyle = "interface",
  roundTrip = false,
  jsonSchema = true,
) {
  const { code } = await generateTypesFromXsd(project.file("schemas/note.xsd"), {
    adapter: fastXmlParserAdapter,
    load: (location) => readFile(location, "utf8"),
    style,
    roundTrip,
    jsonSchema,
  });
  return code;
}

describe("xsd-codegen", () => {
  it("writes the module, following includes relative to the schema", async () => {
    const project = await noteProject();
    const result = await run(project, ["schemas/note.xsd", "--out", "src/note.ts"]);
    expect(result).toEqual({ code: 0, stdout: "Wrote src/note.ts", stderr: "" });
    const written = await readFile(project.file("src/note.ts"), "utf8");
    expect(written).toBe(await expectedCode(project));
    expect(written).toContain("export interface Note extends NoteType {");
  });

  it("writes type aliases with --style type", async () => {
    const project = await noteProject();
    expect(
      (await run(project, ["schemas/note.xsd", "-o", "note.ts", "--style", "type"])).code,
    ).toBe(0);
    expect(await readFile(project.file("note.ts"), "utf8")).toBe(
      await expectedCode(project, "type"),
    );
  });

  it("writes @xsd* tags with --round-trip", async () => {
    const project = await noteProject();
    expect((await run(project, ["schemas/note.xsd", "-o", "note.ts", "--round-trip"])).code).toBe(
      0,
    );
    const written = await readFile(project.file("note.ts"), "utf8");
    expect(written).toBe(await expectedCode(project, "interface", true));
    expect(written).toContain("@xsdSchema note.xsd");
  });

  it("writes JSON Schema tags unless --no-json-schema", async () => {
    const project = await noteProject();
    expect((await run(project, ["schemas/note.xsd", "-o", "with.ts"])).code).toBe(0);
    expect(await readFile(project.file("with.ts"), "utf8")).toContain("@asType integer");
    expect(
      (await run(project, ["schemas/note.xsd", "-o", "without.ts", "--no-json-schema"])).code,
    ).toBe(0);
    const written = await readFile(project.file("without.ts"), "utf8");
    expect(written).toBe(await expectedCode(project, "interface", false, false));
    expect(written).not.toContain("@asType");
  });

  it("writes classes with --style class", async () => {
    const project = await noteProject();
    expect(
      (await run(project, ["schemas/note.xsd", "-o", "note.ts", "--style", "class"])).code,
    ).toBe(0);
    expect(await readFile(project.file("note.ts"), "utf8")).toBe(
      await expectedCode(project, "class"),
    );
  });

  it("keeps the attributes of nil elements with --nil-attributes keep", async () => {
    const project = await createTestProject({
      "nil.xsd": `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:element name="r"><xs:complexType><xs:sequence>
    <xs:element name="d" type="D" nillable="true"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:complexType name="D"><xs:attribute name="why" type="xs:string"/></xs:complexType>
</xs:schema>`,
    });
    const generated = async (...more: string[]) => {
      expect(await run(project, ["nil.xsd", "-o", "nil.ts", ...more])).toMatchObject({ code: 0 });
      return readFile(project.file("nil.ts"), "utf8");
    };
    expect(await generated("--nil-attributes", "keep")).toContain("d: D | DNil;");
    expect(await generated("--nil-attributes", "drop")).toContain("d: D | null;");
    expect(await generated()).toContain("d: D | null;");
    const wrong = await run(project, ["nil.xsd", "-o", "nil.ts", "--nil-attributes", "all"]);
    expect(wrong.code).toBe(2);
    expect(wrong.stderr).toContain("--nil-attributes must be drop or keep, got 'all'");
  });

  it("tags required references to abstract heads with --open-groups", async () => {
    const project = await createTestProject({
      "open.xsd": `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:element name="r"><xs:complexType><xs:sequence><xs:element ref="Head"/></xs:sequence></xs:complexType></xs:element>
  <xs:element name="Head" type="xs:string" abstract="true"/>
  <xs:element name="a" type="xs:string" substitutionGroup="Head"/>
</xs:schema>`,
    });
    const generated = async (...more: string[]) => {
      expect(await run(project, ["open.xsd", "-o", "open.ts", ...more])).toMatchObject({ code: 0 });
      return readFile(project.file("open.ts"), "utf8");
    };
    expect(await generated("--open-groups")).toContain("@xmlOpenGroup");
    expect(await generated()).not.toContain("@xmlOpenGroup");
  });

  it("keeps the digits of numbers with --numbers exact", async () => {
    const project = await createTestProject({
      "long.xsd": `<xs:schema xmlns:xs="${XSD_NAMESPACE}">
  <xs:element name="r"><xs:complexType><xs:attribute name="n" type="xs:long"/></xs:complexType></xs:element>
</xs:schema>`,
    });
    const generated = async (...more: string[]) => {
      expect(await run(project, ["long.xsd", "-o", "long.ts", ...more])).toMatchObject({ code: 0 });
      return readFile(project.file("long.ts"), "utf8");
    };
    expect(await generated("--numbers", "exact")).toContain("n?: bigint;");
    expect(await generated("--numbers", "native")).toContain("n?: number;");
    expect(await generated()).toContain("n?: number;");
    const wrong = await run(project, ["long.xsd", "-o", "long.ts", "--numbers", "all"]);
    expect(wrong.code).toBe(2);
    expect(wrong.stderr).toContain("--numbers must be native or exact, got 'all'");
  });

  it("prints warnings and still succeeds, unless --strict", async () => {
    const project = await noteProject();
    const warning =
      'broken.xsd: warning: element "a": type "Missing" could not be resolved; using AnyType';
    expect(await run(project, ["broken.xsd", "-o", "broken.ts"])).toEqual({
      code: 0,
      stdout: "Wrote broken.ts",
      stderr: `${warning}\nFound 1 warning.`,
    });
    expect(await run(project, ["broken.xsd", "-o", "strict.ts", "--strict"])).toEqual({
      code: 1,
      stdout: "",
      stderr: `${warning}\nFound 1 warning.`,
    });
    await expect(readFile(project.file("strict.ts"), "utf8")).rejects.toThrow();
  });

  it("fetches schemas from http(s) locations", async () => {
    const project = await noteProject();
    const fetched: string[] = [];
    const readUrl = async (url: string): Promise<string> => {
      fetched.push(url);
      return url.endsWith("/note.xsd") ? NOTE_XSD : TYPES_XSD;
    };
    const result = await run(
      project,
      ["https://example.com/schemas/note.xsd", "-o", "note.ts"],
      readUrl,
    );
    expect(result.code).toBe(0);
    expect(fetched).toEqual([
      "https://example.com/schemas/note.xsd",
      "https://example.com/schemas/parts/types.xsd",
    ]);
    expect(await readFile(project.file("note.ts"), "utf8")).toBe(await expectedCode(project));
  });

  describe("--check", () => {
    it("succeeds when the output is up to date", async () => {
      const project = await noteProject();
      await project.write("note.ts", await expectedCode(project));
      expect(await run(project, ["schemas/note.xsd", "-o", "note.ts", "--check"])).toEqual({
        code: 0,
        stdout: "note.ts is up to date",
        stderr: "",
      });
    });

    it("fails without writing when the output is stale or missing", async () => {
      const project = await noteProject();
      await project.write("note.ts", "// old\n");
      expect(await run(project, ["schemas/note.xsd", "-o", "note.ts", "--check"])).toEqual({
        code: 1,
        stdout: "",
        stderr: "note.ts is out of date. Run xsd-codegen without --check to update it.",
      });
      expect(await readFile(project.file("note.ts"), "utf8")).toBe("// old\n");
      expect((await run(project, ["schemas/note.xsd", "-o", "missing.ts", "--check"])).code).toBe(
        1,
      );
    });
  });

  describe("--xml-default", () => {
    const XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns="urn:a=b" targetNamespace="urn:a=b">
  <xs:complexType name="C"><xs:attribute name="n" type="xs:string"/></xs:complexType>
  <xs:complexType name="T"><xs:sequence>
    <xs:element name="c" type="C"/>
    <xs:element name="s" type="xs:string"/>
    <xs:element name="i" type="xs:integer"/>
  </xs:sequence></xs:complexType>
</xs:schema>`;

    it("passes the defaults on, any number of them", async () => {
      const project = await createTestProject({ "a.xsd": XSD });
      const defaults = [
        '{urn:a=b}T/c={ "n": "x=y" }',
        '{urn:a=b}T/s=""',
        "{urn:a=b}T/i=9007199254740993",
      ].flatMap((value) => ["--xml-default", value]);
      const args = ["a.xsd", "-o", "a.ts", "--numbers", "exact", ...defaults];
      const result = await run(project, args);
      expect(result).toEqual({ code: 0, stdout: "Wrote a.ts", stderr: "" });
      const code = await readFile(project.file("a.ts"), "utf8");
      expect(code).toContain('@xmlDefault {"n":"x=y"}');
      expect(code).toContain('@xmlDefault ""');
      expect(code).toContain("@xmlDefault 9007199254740993");
    });

    it("exits with 1 for a name that does not fit", async () => {
      const project = await createTestProject({ "a.xsd": XSD });
      expect(await run(project, ["a.xsd", "-o", "a.ts", "--xml-default", "T/c={}"])).toEqual({
        code: 1,
        stdout: "",
        stderr: 'xsd-codegen: xmlDefaults: the schema has no type "T"',
      });
    });
  });

  describe("--ordered", () => {
    const PAIRS_XSD = `<xs:schema xmlns:xs="${XSD_NAMESPACE}" targetNamespace="urn:p=1">
      <xs:complexType name="Pairs"><xs:sequence maxOccurs="unbounded">
        <xs:element name="k" type="xs:string"/><xs:element name="v" type="xs:string"/>
      </xs:sequence></xs:complexType>
    </xs:schema>`;

    it("orders the types that it names, and can be repeated", async () => {
      const project = await createTestProject({ "p.xsd": PAIRS_XSD });
      const args = ["p.xsd", "-o", "p.ts", "--strict"];
      expect((await run(project, args)).code).toBe(1);
      const name = "{urn:p=1}Pairs";
      expect(await run(project, [...args, "--ordered", name, "--ordered", "*"])).toEqual({
        code: 0,
        stdout: "Wrote p.ts",
        stderr: "",
      });
      expect(await readFile(project.file("p.ts"), "utf8")).toContain(
        "readonly items: readonly (PairsK | PairsV)[];",
      );
    });

    it("fails for a name without effect, and writes nothing", async () => {
      const project = await createTestProject({ "p.xsd": PAIRS_XSD });
      expect(await run(project, ["p.xsd", "-o", "p.ts", "--ordered", "Pairs"])).toEqual({
        code: 1,
        stdout: "",
        stderr: 'xsd-codegen: ordered: the schema has no type "Pairs"',
      });
      await expect(readFile(project.file("p.ts"), "utf8")).rejects.toThrow("ENOENT");
    });
  });

  it("fails when the schema cannot be loaded", async () => {
    const project = await noteProject();
    const result = await run(project, ["nope.xsd", "-o", "nope.ts"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/^xsd-codegen: Could not load ".*nope\.xsd": /);
  });

  it.each([
    [[], "--out is required"],
    [["-o", "x.ts"], "Pass one schema file or URL"],
    [["a.xsd", "b.xsd", "-o", "x.ts"], "Pass one schema file or URL"],
    [
      ["a.xsd", "-o", "x.ts", "--style", "struct"],
      "--style must be interface, type or class, got 'struct'",
    ],
    [
      ["a.xsd", "-o", "x.ts", "--xml-default", "{urn:a=b}T/c"],
      "--xml-default must be <type>/<element>=<JSON>, got '{urn:a=b}T/c'",
    ],
    [
      ["a.xsd", "-o", "x.ts", "--xml-default", "T/c=x"],
      "--xml-default must be <type>/<element>=<JSON>, got 'T/c=x'",
    ],
    [
      ["a.xsd", "-o", "x.ts", "--ordered", "T", "--round-trip"],
      "--ordered cannot be used together with --round-trip",
    ],
    [["--nope"], "Unknown option '--nope'"],
  ])("rejects %j", async (args, message) => {
    const result = await run(await noteProject(), args);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`xsd-codegen: ${message}`);
    expect(result.stderr).toContain("Run xsd-codegen --help for usage.");
  });

  it("prints help and version", async () => {
    const project = await noteProject();
    const help = await run(project, ["--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toMatch(/^Usage: xsd-codegen \[options\] <schema>/);
    const manifest: unknown = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    );
    const version = await run(project, ["-v"]);
    expect(version).toMatchObject({ code: 0, stderr: "" });
    expect(manifest).toMatchObject({ version: version.stdout });
  });
});

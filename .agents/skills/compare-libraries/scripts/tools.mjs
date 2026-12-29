/**
 * How each library is used, as its README says.
 *
 * - `generate` writes TypeScript for a schema into a directory, and gives the files.
 * - `entry` is the source of a module with `read(xml, notice)`, and `write(value)` if the
 *   library writes. `notice` is for what a library reports without throwing.
 */
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";

const run = promisify(execFile);
const read = (directory, file) => readFileSync(path.join(directory, file), "utf8");

/** What the commands warned about since `takeWarnings` was called last. */
let warnings = [];

export function takeWarnings() {
  const taken = warnings;
  warnings = [];
  return taken;
}

/** Runs the command of a package in the directory. */
async function command(script, args, cwd) {
  const file = path.resolve("node_modules", script);
  try {
    const { stdout, stderr } = await run(process.execPath, [file, ...args], {
      cwd,
      timeout: 60_000,
    });
    const lines = `${stdout}\n${stderr}`.split("\n");
    warnings.push(...lines.filter((line) => /warning:|^warn/i.test(line.trim())));
  } catch (error) {
    const lines = `${error.stderr ?? ""}\n${error.stdout ?? ""}`.split("\n");
    const line = lines.find((text) => /error|cannot|not supported|unsupported/i.test(text));
    throw new Error((line ?? error.message).trim().slice(0, 200), { cause: error });
  }
}

/** The first group of a pattern, which has to be there. */
function match(text, pattern, what) {
  const found = pattern.exec(text)?.[1];
  if (found === undefined) {
    throw new Error(`the generated code has no ${what}`);
  }
  return found;
}

/** The function of xmlez for a root. Its name can be a constant of the module. */
function xmlezName(code, { uri, name }) {
  const full = uri === "" ? name : `{${uri}}${name}`;
  const constants = new Map(
    [...code.matchAll(/^const (N\d+) =\s+("[^"]*");$/gm)].map(([, id, text]) => [id, text]),
  );
  for (const part of code.split(/^export function parse/m).slice(1)) {
    const [, root] = /return rootOf\(\s*xml,\s*adapter,\s*([^,]+),/.exec(part) ?? [];
    if ((constants.get(root) ?? root) === JSON.stringify(full)) {
      return match(part, /^(\w+)/, `name for ${full}`);
    }
  }
  throw new Error(`the generated code has no root ${full}`);
}

/** xmlez, with one of its adapters in Node.js. In a browser it uses the DOMParser. */
const xmlezWith = (nodeAdapter, nodePackage) => ({
  packages: ["@xmlez/xml-docs", "@xmlez/xsd-codegen"],
  async generate(directory, { isPrecise }) {
    const options = isPrecise ? ["--numbers", "exact"] : [];
    await command(
      "@xmlez/xsd-codegen/dist/bin.js",
      ["schema.xsd", "--out", "types.ts", ...options],
      directory,
    );
    await command("@xmlez/xml-docs/dist/bin.js", ["types.ts", "--out", "parser.ts"], directory);
    return ["types.ts", "parser.ts"];
  },
  entry(directory, root, { isBrowser, isReadOnly }) {
    const name = xmlezName(read(directory, "parser.ts"), root);
    const adapter = isBrowser ? "domParserAdapter" : nodeAdapter;
    const from = isBrowser ? "adapter-domparser" : nodePackage;
    const imports = `import { ${adapter} as adapter } from "@xmlez/${from}";`;
    const reader = `import { parse${name} } from "./parser.ts";
        export const read = (xml, notice) =>
          parse${name}(xml, adapter, notice && { onReport: notice });`;
    const writer = `import { build${name} } from "./parser.ts";
        export const write = (value) => build${name}(value, adapter);`;
    return [imports, reader, isReadOnly ? "" : writer].join("\n");
  },
});

export const tools = {
  xmlez: xmlezWith("fastXmlParserAdapter", "adapter-fast-xml-parser"),
  "xmlez-sax": xmlezWith("saxAdapter", "adapter-sax"),
  "xsd-to-zod": {
    packages: ["xsd-to-zod"],
    async generate(directory, { isPrecise }) {
      const options = isPrecise ? ["--integers", "bigint", "--decimal", "string"] : [];
      await command(
        "xsd-to-zod/dist/cli.js",
        ["schema.xsd", "-o", "generated", ...options],
        directory,
      );
      return ["generated/schema.zod.ts"];
    },
    entry(directory, { uri, name }, { isReadOnly }) {
      const code = read(directory, "generated/schema.zod.ts");
      const at = code.search(new RegExp(`root: ["']\\{${RegExp.escape(uri)}\\}${name}["']`));
      const before = [...code.slice(0, Math.max(at, 0)).matchAll(/export const (\w+)/g)];
      const root = match(before.at(-1)?.[0] ?? "", /(\w+)$/, `root ${name}`);
      return `import { parseXml${isReadOnly ? "" : ", serializeXml"} } from "xsd-to-zod";
        import { ${root} as root } from "./generated/schema.zod.ts";
        export const read = (xml) => parseXml(root, xml);
        ${isReadOnly ? "" : "export const write = (value) => serializeXml(root, value);"}`;
    },
  },
  "xml-poto": {
    packages: ["@cerios/xml-poto-codegen", "@cerios/xml-poto"],
    async generate(directory) {
      const source = { xsdPath: "./schema.xsd", outputPath: "./types.ts", outputStyle: "per-xsd" };
      writeFileSync(
        path.join(directory, "xml-poto-codegen.config.json"),
        JSON.stringify({ sources: [source] }),
      );
      await command("@cerios/xml-poto-codegen/dist/cli.cjs", ["generate"], directory);
      return ["types.ts"];
    },
    entry(directory, { name }, { isReadOnly }) {
      const root = match(
        read(directory, "types.ts"),
        new RegExp(`@XmlRoot\\(\\{\\s*name: '${name}'[^@]*?export (?:abstract )?class (\\w+)`),
        `root ${name}`,
      );
      return `import { XmlSerializer } from "@cerios/xml-poto";
        import { ${root} as Root } from "./types.ts";
        const serializer = new XmlSerializer();
        export const read = (xml) => serializer.fromXml(xml, Root);
        ${isReadOnly ? "" : "export const write = (value) => serializer.toXml(value);"}`;
    },
  },
  xenever: {
    packages: ["xenever"],
    async generate(directory, { isPrecise }) {
      const options = isPrecise ? ["--bigint"] : [];
      await command(
        "xenever/bin.mjs",
        ["schema.xsd", "--write", "-o", "types.ts", ...options],
        directory,
      );
      return ["types.ts"];
    },
    entry(directory, { name }) {
      const root = match(
        read(directory, "types.ts"),
        new RegExp(`export const (\\w+): x\\.ElementSchema<"${name}"`),
        `root ${name}`,
      );
      return `import { parse } from "xenever";
        import { ${root} as root } from "./types.ts";
        export const read = (xml) => parse(xml, root);`;
    },
  },
  "ts-xsd": {
    packages: ["@abapify/ts-xsd"],
    async generate(directory) {
      const library = await import("@abapify/ts-xsd");
      const file = path.join(directory, "schema.xsd");
      const schema = library.loadSchema(file, { autoResolve: true });
      writeFileSync(path.join(directory, "schema.json"), JSON.stringify(schema));
      const { code } = library.generateInterfaces(schema);
      writeFileSync(path.join(directory, "types.ts"), code);
      return ["types.ts"];
    },
    entry(_directory, { name }, { isReadOnly }) {
      const writer = `import { buildXml } from "@abapify/ts-xsd";
        export const write = (value) => buildXml(schema, value, { rootElement: "${name}" });`;
      return `import { parseXml } from "@abapify/ts-xsd";
        import schema from "./schema.json";
        export const read = (xml) => parseXml(schema, xml);
        ${isReadOnly ? "" : writer}`;
    },
  },
  "fast-xml-parser": {
    packages: ["fast-xml-parser"],
    // It has no schema, so there is nothing to generate and no types to check.
    generate: async () => [],
    entry(_directory, _root, { isReadOnly }) {
      const options = `{ ignoreAttributes: false, parseTagValue: false, parseAttributeValue: false, suppressBooleanAttributes: false }`;
      return `import { XMLParser${isReadOnly ? "" : ", XMLBuilder"} } from "fast-xml-parser";
        const parser = new XMLParser(${options});
        export const read = (xml) => parser.parse(xml);
        ${isReadOnly ? "" : `const builder = new XMLBuilder(${options}); export const write = (value) => builder.build(value);`}`;
    },
  },
};

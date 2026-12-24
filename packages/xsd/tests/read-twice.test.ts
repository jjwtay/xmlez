/** A file that is both imported and included is read twice, which changes nothing. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, it } from "vitest";

import { XSD_NAMESPACE, loadSchemaSet, type SchemaComponent, type SchemaSet } from "@xmlez/xsd";

type Documents = Readonly<Record<string, string>>;

/** A schema for the namespace `urn:a`, whose components are named with the prefix `a`. */
const schema = (content: string, namespace = "urn:a"): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" xmlns:a="urn:a" targetNamespace="${namespace}">${content}</xs:schema>`;

const include = (location: string): string => `<xs:include schemaLocation="${location}"/>`;

/** `T`, with an attribute. */
const type = (attribute: string): string =>
  `<xs:complexType name="T"><xs:attribute name="${attribute}"/></xs:complexType>`;

const redefine = (location: string, attribute: string): string =>
  `<xs:redefine schemaLocation="${location}">
    <xs:complexType name="T"><xs:complexContent><xs:extension base="a:T">
      <xs:attribute name="${attribute}"/>
    </xs:extension></xs:complexContent></xs:complexType>
  </xs:redefine>`;

const override = (location: string, attribute: string): string =>
  `<xs:override schemaLocation="${location}">${type(attribute)}</xs:override>`;

/** Loads a schema that imports the given files, in that order. */
const loadImporting = (locations: readonly string[], documents: Documents): Promise<SchemaSet> =>
  loadSchemaSet("main.xsd", {
    adapter,
    load: (location) => {
      if (location === "main.xsd") {
        const imports = locations.map(
          (next) => `<xs:import namespace="urn:a" schemaLocation="${next}"/>`,
        );
        return schema(imports.join(""), "urn:main");
      }
      const text = documents[location];
      if (text === undefined) {
        throw new Error("no such file");
      }
      return text;
    },
  });

/** The files of a component and of what it redefines, in order. */
const chainOf = (component: SchemaComponent<unknown> | undefined): string[] =>
  component === undefined ? [] : [component.document.location, ...chainOf(component.redefines)];

const typeOf = (set: SchemaSet): string[] => chainOf(set.types.get("{urn:a}T"));

const messagesOf = (set: SchemaSet): string[] => set.diagnostics.map(({ message }) => message);

/** Every order of the entries. */
const ordersOf = (entries: readonly string[]): string[][] =>
  entries.length < 2
    ? [[...entries]]
    : entries.flatMap((first) =>
        ordersOf(entries.filter((entry) => entry !== first)).map((rest) => [first, ...rest]),
      );

describe("a file that is imported and included", () => {
  const kinds = `${type("x")}<xs:element name="e"/><xs:attribute name="b"/>
    <xs:group name="g"><xs:sequence/></xs:group><xs:attributeGroup name="g"/>`;

  it.each(ordersOf(["types.xsd", "a.xsd"]))("gives no warnings: %s, %s", async (...order) => {
    const set = await loadImporting(order, {
      "types.xsd": schema(kinds),
      "a.xsd": schema(include("types.xsd")),
    });
    expect(set.diagnostics).toEqual([]);
    expect(typeOf(set)).toEqual(["types.xsd"]);
  });

  it.each(ordersOf(["a.xsd", "b.xsd"]))(
    "gives no warnings in a circle of includes: %s, %s",
    async (...order) => {
      const set = await loadImporting(order, {
        "a.xsd": schema(`${include("b.xsd")}${type("x")}`),
        "b.xsd": schema(`${include("a.xsd")}<xs:element name="e" type="a:T"/>`),
      });
      expect(set.diagnostics).toEqual([]);
      expect(typeOf(set)).toEqual(["a.xsd"]);
      expect([...set.elements.keys()]).toEqual(["{urn:a}e"]);
    },
  );

  it("still belongs to each namespace that includes it, when it has none", async () => {
    const chameleon = `<xs:schema xmlns:xs="${XSD_NAMESPACE}">${type("x")}</xs:schema>`;
    const set = await loadImporting(["a.xsd", "b.xsd"], {
      "types.xsd": chameleon,
      "a.xsd": schema(include("types.xsd")),
      "b.xsd": schema(include("types.xsd"), "urn:b"),
    });
    expect(set.diagnostics).toEqual([]);
    expect([...set.types.keys()]).toEqual(["{urn:a}T", "{urn:b}T"]);
  });
});

describe("a real duplicate still gives a warning", () => {
  const duplicate = 'Duplicate type "{urn:a}T"';

  it("in two files", async () => {
    const set = await loadImporting(["a.xsd", "b.xsd"], {
      "a.xsd": schema(type("x")),
      "b.xsd": schema(type("y")),
    });
    expect(messagesOf(set)).toEqual([duplicate]);
  });

  it("once, in a file that is read twice", async () => {
    const set = await loadImporting(["types.xsd", "a.xsd"], {
      "types.xsd": schema(type("x") + type("y")),
      "a.xsd": schema(include("types.xsd")),
    });
    expect(messagesOf(set)).toEqual([duplicate]);
  });

  it("in a file that is read twice and another one", async () => {
    const set = await loadImporting(["types.xsd", "a.xsd"], {
      "types.xsd": schema(type("x")),
      "a.xsd": schema(include("types.xsd") + type("y")),
    });
    expect(messagesOf(set)).toEqual([duplicate]);
  });
});

describe("a redefinition keeps its original", () => {
  const documents = {
    "base.xsd": schema(type("x")),
    "outer.xsd": schema(include("base.xsd")),
    "r.xsd": schema(redefine("base.xsd", "y")),
    "r2.xsd": schema(redefine("r.xsd", "z")),
    "outer-r.xsd": schema(redefine("outer.xsd", "y")),
    "includes-r.xsd": schema(include("r.xsd")),
  };

  it.each(ordersOf(["base.xsd", "r.xsd"]))("beside its file: %s, %s", async (...order) => {
    const set = await loadImporting(order, documents);
    expect(set.diagnostics).toEqual([]);
    expect(typeOf(set)).toEqual(["r.xsd", "base.xsd"]);
  });

  it.each(ordersOf(["base.xsd", "outer-r.xsd"]))(
    "that is in a file which the redefined one includes: %s, %s",
    async (...order) => {
      const set = await loadImporting(order, documents);
      expect(set.diagnostics).toEqual([]);
      expect(typeOf(set)).toEqual(["outer-r.xsd", "base.xsd"]);
    },
  );

  it.each(ordersOf(["r.xsd", "includes-r.xsd"]))(
    "when its own file is read twice: %s, %s",
    async (...order) => {
      const set = await loadImporting(order, documents);
      expect(set.diagnostics).toEqual([]);
      expect(typeOf(set)).toEqual(["r.xsd", "base.xsd"]);
    },
  );

  it.each(ordersOf(["base.xsd", "r.xsd", "r2.xsd"]))(
    "in a chain of two: %s, %s, %s",
    async (...order) => {
      const set = await loadImporting(order, documents);
      expect(set.diagnostics).toEqual([]);
      expect(typeOf(set)).toEqual(["r2.xsd", "r.xsd", "base.xsd"]);
    },
  );
});

describe("the last override wins", () => {
  const documents = {
    "base.xsd": schema(type("x")),
    "o1.xsd": schema(override("base.xsd", "y")),
    "o2.xsd": schema(override("o1.xsd", "z")),
  };

  it.each(ordersOf(["base.xsd", "o1.xsd", "o2.xsd"]))("%s, %s, %s", async (...order) => {
    const set = await loadImporting(order, documents);
    expect(set.diagnostics).toEqual([]);
    expect(typeOf(set)).toEqual(["o2.xsd"]);
  });
});

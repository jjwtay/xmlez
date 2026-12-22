import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  XSD_NAMESPACE,
  clarkName,
  loadSchemaSet,
  splitClarkName,
  type Element,
  type SchemaComponent,
  type SchemaSet,
} from "@xmlez/xsd";

/** Loads schemas from an in-memory map of location → XML. */
function loaderFor(files: Readonly<Record<string, string>>): (location: string) => string {
  return (location) => {
    const xml = files[location];
    if (xml === undefined) {
      throw new Error(`not found: ${location}`);
    }
    return xml;
  };
}

function schema(attributes: string, body: string): string {
  return `<xs:schema xmlns:xs="${XSD_NAMESPACE}" ${attributes}>${body}</xs:schema>`;
}

async function load(
  files: Readonly<Record<string, string>>,
  entry = "main.xsd",
): Promise<SchemaSet> {
  return loadSchemaSet(entry, { adapter: fastXmlParserAdapter, load: loaderFor(files) });
}

describe("clarkName", () => {
  it("formats and splits {namespace}local names", () => {
    expect(clarkName("urn:a", "item")).toBe("{urn:a}item");
    expect(clarkName(undefined, "item")).toBe("item");
    expect(splitClarkName("{urn:a}item")).toEqual({ namespace: "urn:a", local: "item" });
    expect(splitClarkName("item")).toEqual({ namespace: undefined, local: "item" });
  });
});

describe("loadSchemaSet", () => {
  it("indexes top-level components by qualified name", async () => {
    const set = await load({
      "main.xsd": schema(
        `targetNamespace="urn:lib" xmlns:lib="urn:lib"`,
        `<xs:element name="library" type="lib:Library"/>
         <xs:complexType name="Library"/>
         <xs:simpleType name="Isbn"><xs:restriction base="xs:string"/></xs:simpleType>
         <xs:group name="Common"><xs:sequence/></xs:group>
         <xs:attributeGroup name="Audit"/>
         <xs:attribute name="lang" type="xs:language"/>`,
      ),
    });
    expect([...set.elements.keys()]).toEqual(["{urn:lib}library"]);
    expect([...set.types.keys()]).toEqual(["{urn:lib}Library", "{urn:lib}Isbn"]);
    expect([...set.groups.keys()]).toEqual(["{urn:lib}Common"]);
    expect([...set.attributeGroups.keys()]).toEqual(["{urn:lib}Audit"]);
    expect([...set.attributes.keys()]).toEqual(["{urn:lib}lang"]);
    expect(set.diagnostics).toEqual([]);

    const library = set.elements.get("{urn:lib}library");
    expect(library?.node).toMatchObject({ kind: "element", name: "library" });
    expect(library?.document).toMatchObject({
      location: "main.xsd",
      targetNamespace: "urn:lib",
      namespaces: { xs: XSD_NAMESPACE, lib: "urn:lib" },
    });
  });

  it("resolves QNames against a document's namespace declarations", async () => {
    const set = await load({
      "main.xsd": `<schema xmlns="${XSD_NAMESPACE}" xmlns:lib="urn:lib" targetNamespace="urn:lib"/>`,
    });
    const [document] = set.documents;
    if (document === undefined) {
      throw new Error("no document");
    }
    expect(set.resolveQName("lib:Book", document)).toBe("{urn:lib}Book");
    expect(set.resolveQName("string", document)).toBe(`{${XSD_NAMESPACE}}string`);
    expect(set.resolveQName("xml:lang", document)).toBe(
      "{http://www.w3.org/XML/1998/namespace}lang",
    );
    expect(set.resolveQName("other:Book", document)).toBeUndefined();
    // Every JavaScript object has a property of this name.
    expect(set.resolveQName("toString:Book", document)).toBeUndefined();
  });

  it("follows includes and imports relative to the including document", async () => {
    const set = await load(
      {
        "schemas/main.xsd": schema(
          `targetNamespace="urn:lib" xmlns:c="urn:common"`,
          `<xs:include schemaLocation="parts/types.xsd"/>
           <xs:import namespace="urn:common" schemaLocation="../common/common.xsd"/>
           <xs:element name="library"/>`,
        ),
        "schemas/parts/types.xsd": schema(
          `targetNamespace="urn:lib"`,
          `<xs:complexType name="Library"/>`,
        ),
        "common/common.xsd": schema(
          `targetNamespace="urn:common"`,
          `<xs:simpleType name="Code"><xs:restriction base="xs:string"/></xs:simpleType>`,
        ),
      },
      "schemas/main.xsd",
    );
    expect(set.documents.map((document) => document.location)).toEqual([
      "schemas/main.xsd",
      "schemas/parts/types.xsd",
      "common/common.xsd",
    ]);
    expect([...set.types.keys()]).toEqual(["{urn:lib}Library", "{urn:common}Code"]);
    expect([...set.elements.keys()]).toEqual(["{urn:lib}library"]);
  });

  it("resolves locations against URLs", async () => {
    const set = await load(
      {
        "https://example.com/xsd/main.xsd": schema(
          ``,
          `<xs:include schemaLocation="../shared/a.xsd"/>`,
        ),
        "https://example.com/shared/a.xsd": schema(``, `<xs:element name="a"/>`),
      },
      "https://example.com/xsd/main.xsd",
    );
    expect([...set.elements.keys()]).toEqual(["a"]);
  });

  it("loads each document once", async () => {
    const set = await load({
      "main.xsd": schema(
        ``,
        `<xs:include schemaLocation="a.xsd"/><xs:include schemaLocation="./a.xsd"/>`,
      ),
      "a.xsd": schema(``, `<xs:include schemaLocation="main.xsd"/><xs:element name="a"/>`),
    });
    expect(set.documents.map((document) => document.location)).toEqual(["main.xsd", "a.xsd"]);
    expect(set.diagnostics).toEqual([]);
  });

  it("gives chameleon includes the including schema's namespace", async () => {
    const set = await load({
      "main.xsd": schema(
        `targetNamespace="urn:lib"`,
        `<xs:include schemaLocation="chameleon.xsd"/>`,
      ),
      "chameleon.xsd": schema(
        ``,
        `<xs:element name="note" type="Text"/><xs:simpleType name="Text"><xs:restriction base="xs:string"/></xs:simpleType>`,
      ),
    });
    expect([...set.elements.keys()]).toEqual(["{urn:lib}note"]);
    const note = set.elements.get("{urn:lib}note");
    if (note === undefined) {
      throw new Error("no note");
    }
    expect(note.document.targetNamespace).toBe("urn:lib");
    expect(set.resolveQName("Text", note.document)).toBe("{urn:lib}Text");
  });

  it("lets redefine and override replace components", async () => {
    const set = await load({
      "main.xsd": schema(
        ``,
        `<xs:redefine schemaLocation="base.xsd"><xs:complexType name="A"><xs:sequence/></xs:complexType></xs:redefine>
         <xs:override schemaLocation="other.xsd"><xs:element name="b" type="xs:int"/></xs:override>`,
      ),
      "base.xsd": schema(``, `<xs:complexType name="A"/>`),
      "other.xsd": schema(``, `<xs:element name="b" type="xs:string"/>`),
    });
    expect(set.types.get("A")?.node).toMatchObject({ particle: { kind: "sequence" } });
    expect(set.types.get("A")?.document.location).toBe("main.xsd");
    expect(set.elements.get("b")?.node).toMatchObject({ type: "xs:int" });
    expect(set.diagnostics).toEqual([]);
  });

  it("indexes substitution groups by head", async () => {
    const set = await load({
      "main.xsd": schema(
        `targetNamespace="urn:s" xmlns:s="urn:s"`,
        `<xs:element name="shape" abstract="true"/>
         <xs:element name="circle" substitutionGroup="s:shape"/>
         <xs:element name="square" substitutionGroup="s:shape"/>
         <xs:element name="roundedSquare" substitutionGroup="s:square s:shape"/>`,
      ),
    });
    expect(Object.fromEntries(set.substitutionGroups)).toEqual({
      "{urn:s}shape": ["{urn:s}circle", "{urn:s}square", "{urn:s}roundedSquare"],
      "{urn:s}square": ["{urn:s}roundedSquare"],
    });
  });

  it("reports problems as warnings and keeps going", async () => {
    const set = await load({
      "main.xsd": schema(
        `xmlns:s="urn:s"`,
        `<xs:import namespace="urn:missing" schemaLocation="missing.xsd"/>
         <xs:import namespace="urn:nowhere"/>
         <xs:import namespace="http://www.w3.org/XML/1998/namespace"/>
         <xs:include schemaLocation="broken.xsd"/>
         <xs:element name="a"/>
         <xs:element name="a"/>
         <xs:element name="b" substitutionGroup="nope:x"/>`,
      ),
      "broken.xsd": "<xs:schema",
    });
    expect(set.diagnostics).toEqual([
      {
        severity: "warning",
        location: "main.xsd",
        message: 'Could not load "missing.xsd": not found: missing.xsd',
      },
      {
        severity: "warning",
        location: "main.xsd",
        message: 'Import of "urn:nowhere" has no schemaLocation',
      },
      {
        severity: "warning",
        location: "main.xsd",
        message: expect.stringMatching(/^Could not load "broken\.xsd": /),
      },
      { severity: "warning", location: "main.xsd", message: 'Duplicate element "a"' },
      { severity: "warning", location: "main.xsd", message: 'Unknown prefix in QName "nope:x"' },
    ]);
    expect([...set.elements.keys()]).toEqual(["a", "b"]);
  });

  it("rejects an entry schema that cannot be loaded", async () => {
    await expect(load({}, "nope.xsd")).rejects.toThrow(
      'Could not load "nope.xsd": not found: nope.xsd',
    );
    await expect(load({ "main.xsd": "<root/>" })).rejects.toThrow('Could not load "main.xsd"');
  });

  it("accepts asynchronous loaders", async () => {
    const set = await loadSchemaSet("main.xsd", {
      adapter: fastXmlParserAdapter,
      load: async () => schema(``, `<xs:element name="a"/>`),
    });
    expect([...set.elements.keys()]).toEqual(["a"]);
  });

  it("types components", () => {
    expectTypeOf<SchemaSet["elements"]>().toEqualTypeOf<
      ReadonlyMap<string, SchemaComponent<Element>>
    >();
  });
});

/** What `xs:redefine` replaces stays available, and what cannot be right gives a warning. */

import { fastXmlParserAdapter as adapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  XSD_NAMESPACE,
  loadSchemaSet,
  type ComplexType,
  type SchemaComponent,
  type SchemaSet,
  type SimpleType,
} from "@xmlez/xsd";

const schema = (content: string, attributes = ""): string =>
  `<xs:schema xmlns:xs="${XSD_NAMESPACE}" ${attributes}>${content}</xs:schema>`;

const T = '<xs:complexType name="T"><xs:attribute name="x"/></xs:complexType>';

const extension = (attribute: string, base = "T"): string =>
  `<xs:complexType name="T"><xs:complexContent><xs:extension base="${base}">
    <xs:attribute name="${attribute}"/>
  </xs:extension></xs:complexContent></xs:complexType>`;

const redefine = (content: string, location = "base.xsd"): string =>
  `<xs:redefine schemaLocation="${location}">${content}</xs:redefine>`;

const include = (location: string): string => `<xs:include schemaLocation="${location}"/>`;

const load = (documents: Readonly<Record<string, string>>): Promise<SchemaSet> =>
  loadSchemaSet("main.xsd", {
    adapter,
    load: (location) => {
      const text = documents[location];
      if (text === undefined) {
        throw new Error("no such file");
      }
      return text;
    },
  });

/** The documents of a component and of what it redefines, in order. */
const chainOf = (component: SchemaComponent<unknown> | undefined): string[] =>
  component === undefined ? [] : [component.document.location, ...chainOf(component.redefines)];

describe("the component that a redefinition replaces", () => {
  it("is in `redefines`, for each kind", async () => {
    const set = await load({
      "base.xsd": schema(
        `${T}<xs:simpleType name="S"><xs:restriction base="xs:string"/></xs:simpleType>
         <xs:group name="g"><xs:sequence/></xs:group><xs:attributeGroup name="g"/>`,
      ),
      "main.xsd": schema(
        redefine(
          `${extension("y")}
           <xs:simpleType name="S"><xs:restriction base="S"/></xs:simpleType>
           <xs:group name="g"><xs:sequence/></xs:group><xs:attributeGroup name="g"/>`,
        ),
      ),
    });
    expect(set.diagnostics).toEqual([]);
    for (const component of [
      set.types.get("T"),
      set.types.get("S"),
      set.groups.get("g"),
      set.attributeGroups.get("g"),
    ]) {
      expect(chainOf(component)).toEqual(["main.xsd", "base.xsd"]);
      expect(component?.redefines?.key).toBe(component?.key);
    }
    expect(set.types.get("T")?.redefines?.node).toMatchObject({ attributes: [{ name: "x" }] });
    expectTypeOf(set.types.get("T")?.redefines).toEqualTypeOf<
      SchemaComponent<SimpleType | ComplexType> | undefined
    >();
  });

  it("is not there for other components, nor for xs:override", async () => {
    const set = await load({
      "base.xsd": schema(T),
      "main.xsd": schema(
        `<xs:override schemaLocation="base.xsd">${T}</xs:override><xs:element name="e" type="T"/>`,
      ),
    });
    expect(set.types.get("T")).not.toHaveProperty("redefines");
    expect(set.elements.get("e")).not.toHaveProperty("redefines");
  });

  it("is a redefinition itself when that is what is redefined", async () => {
    const set = await load({
      "base.xsd": schema(T),
      "a.xsd": schema(redefine(extension("y"))),
      "main.xsd": schema(redefine(extension("z"), "a.xsd")),
    });
    expect(set.diagnostics).toEqual([]);
    expect(chainOf(set.types.get("T"))).toEqual(["main.xsd", "a.xsd", "base.xsd"]);
  });

  it("can be in a schema that the redefined one includes, also when it is loaded before", async () => {
    const set = await load({
      "inner.xsd": schema(T),
      "base.xsd": schema(include("inner.xsd")),
      "main.xsd": schema(
        `${include("inner.xsd")}${redefine(extension("y", "t:T"))}`,
        'targetNamespace="urn:t" xmlns:t="urn:t"',
      ),
    });
    expect(set.diagnostics).toEqual([]);
    expect(chainOf(set.types.get("{urn:t}T"))).toEqual(["main.xsd", "inner.xsd"]);
  });
});

describe("a redefinition that cannot be right", () => {
  it("gives a warning when there is no original", async () => {
    const set = await load({
      "base.xsd": schema(""),
      "main.xsd": schema(redefine(extension("y"))),
    });
    expect(set.types.get("T")).not.toHaveProperty("redefines");
    expect(set.diagnostics).toEqual([
      {
        severity: "warning",
        location: "main.xsd",
        message: 'Redefined type "T" is not in "base.xsd"',
      },
    ]);
  });

  it("gives that warning after the one for a schema that cannot be loaded", async () => {
    const set = await load({ "main.xsd": schema(redefine(extension("y"))) });
    expect(set.diagnostics.map(({ message }) => message)).toEqual([
      'Could not load "base.xsd": no such file',
      'Redefined type "T" is not in "base.xsd"',
    ]);
  });

  it("gives a warning when another redefinition of the same original is replaced", async () => {
    const set = await load({
      "base.xsd": schema(T),
      "a.xsd": schema(redefine(extension("a"))),
      "b.xsd": schema(redefine(extension("b"))),
      "main.xsd": schema(`${include("a.xsd")}${include("b.xsd")}`),
    });
    // The last one, on the original: nothing of the other is in it.
    expect(chainOf(set.types.get("T"))).toEqual(["b.xsd", "base.xsd"]);
    expect(set.diagnostics).toEqual([
      {
        severity: "warning",
        location: "b.xsd",
        message:
          'The type "T" is redefined here and in "a.xsd", which do not build on each other: only the one here is used',
      },
    ]);
  });

  it("does not run forever when schemas redefine each other", async () => {
    const set = await load({
      "main.xsd": schema(`${redefine(extension("a"), "b.xsd")}${T}`),
      "b.xsd": schema(redefine(extension("b"), "main.xsd")),
    });
    expect(set.types.has("T")).toBe(true);
  });
});

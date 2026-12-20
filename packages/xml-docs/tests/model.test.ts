import { describe, expect, expectTypeOf, it } from "vitest";

import {
  extractModel,
  type AliasModel,
  type Annotation,
  type ChoiceMember,
  type DocumentModel,
  type ElementField,
  type ExtractModelResult,
  type FieldModel,
  type KindField,
  type TypeModel,
} from "@xmlez/xml-docs";

import { createTestProject } from "./helpers.js";

const SOURCE = `
/**
 * A shape.
 *
 * @xsdComplexType s:Shape
 */
export interface Shape {
  /**
   * Its identifier.
   *
   * @xmlAttribute
   * @xsdAttributes type=xs:ID
   */
  id?: string;
  size: Size;
  corners?: readonly Size[];
  mood?: Mood;
}

export interface Circle extends Shape {
  radius: number;
}

export type Square = Shape & {
  side: number;
};

export class Base {
  /** @xmlAttribute */
  declare readonly name: string;

  constructor(init: Base) {
    Object.assign(this, init);
  }
}

export class Derived extends Base {
  declare readonly extra: string;

  constructor(init: Derived) {
    super(init);
  }
}

/**
 * A size.
 *
 * @xsdFacets minInclusive=0
 */
export type Size = number;

export type Mood = "happy" | "sad";

export type Sizes = readonly number[];

/** @xmlRoot shapes */
export interface Shapes {
  circle?: Circle[];
}

interface NotExported {
  value: string;
}

export type Unused = NotExported;
`;

async function extractSource(): Promise<ExtractModelResult> {
  const project = await createTestProject({ "model.ts": SOURCE });
  return project.withProgram(["model.ts"], (program) => extractModel(program));
}

function typeNamed(model: DocumentModel, name: string): TypeModel {
  const type = model.types.find((candidate) => candidate.name === name);
  if (type === undefined) {
    throw new Error(`no type ${name}`);
  }
  return type;
}

function fieldNamed(type: TypeModel, property: string): FieldModel {
  const field = type.fields.find((candidate) => candidate.property === property);
  if (field === undefined) {
    throw new Error(`no field ${property}`);
  }
  return field;
}

describe("extractModel", () => {
  it("describes every exported object type and scalar alias of the files", async () => {
    const { model, diagnostics } = await extractSource();
    expect(diagnostics).toEqual([]);
    expect(model.types.map((type) => type.name)).toEqual([
      "Shape",
      "Circle",
      "Square",
      "Base",
      "Derived",
      "Shapes",
    ]);
    expect(model.aliases.map((alias) => alias.name)).toEqual(["Size", "Mood", "Sizes"]);
    expect([...model.roots]).toEqual([["Shapes", "shapes"]]);
  });

  it("keeps documentation and tags that are not @xml* tags", async () => {
    const { model } = await extractSource();
    const shape = typeNamed(model, "Shape");
    expect(shape.doc).toBe("A shape.");
    expect(shape.annotations).toEqual([{ name: "xsdComplexType", text: "s:Shape" }]);
    expect(fieldNamed(shape, "id")).toMatchObject({
      doc: "Its identifier.",
      annotations: [{ name: "xsdAttributes", text: "type=xs:ID" }],
    });
    expect(model.aliases[0]).toEqual({
      name: "Size",
      fileName: expect.stringMatching(/model\.ts$/),
      type: { kind: "number" },
      doc: "A size.",
      annotations: [{ name: "xsdFacets", text: "minInclusive=0" }],
    });
    expect(model.aliases[2]?.type).toEqual({ kind: "tokens", item: { kind: "number" } });
  });

  it("names the base type and where each field is declared", async () => {
    const { model } = await extractSource();
    expect(typeNamed(model, "Shape").base).toBeUndefined();
    expect(typeNamed(model, "Circle").base).toBe("Shape");
    expect(typeNamed(model, "Square").base).toBe("Shape");
    expect(typeNamed(model, "Derived").base).toBe("Base");
    const circle = typeNamed(model, "Circle");
    expect(fieldNamed(circle, "id").declaredBy).toBe("Shape");
    expect(fieldNamed(circle, "radius").declaredBy).toBe("Circle");
    expect(fieldNamed(typeNamed(model, "Square"), "side").declaredBy).toBe("Square");
    expect(fieldNamed(typeNamed(model, "Derived"), "extra").declaredBy).toBe("Derived");
  });

  it("names the alias a field's value refers to", async () => {
    const { model } = await extractSource();
    const shape = typeNamed(model, "Shape");
    expect(fieldNamed(shape, "size").alias).toBe("Size");
    expect(fieldNamed(shape, "corners").alias).toBe("Size");
    expect(fieldNamed(shape, "mood").alias).toBe("Mood");
    expect(fieldNamed(shape, "id").alias).toBeUndefined();
  });

  it("keeps string literals in the order they are written", async () => {
    // The checker orders union members by when each literal type was first
    // created: "m" (in Labels) before "s".
    const project = await createTestProject({
      "model.ts": `
export interface Labels {
  /** @xmlAttribute */
  m?: "m";
  /** @xmlAttribute */
  size?: "s" | "m";
  codes?: readonly Size[];
}

export type Size = "s" | "m";

export type Codes = readonly Size[];
`,
    });
    const { model } = project.withProgram(["model.ts"], (program) => extractModel(program));
    const labels = typeNamed(model, "Labels");
    const sizeOrder = { kind: "enum", values: ["s", "m"], allowNumber: false };
    expect(fieldNamed(labels, "size")).toMatchObject({ type: sizeOrder });
    expect(fieldNamed(labels, "codes")).toMatchObject({ type: sizeOrder });
    expect(model.aliases.map((alias) => [alias.name, alias.type])).toEqual([
      ["Size", sizeOrder],
      ["Codes", { kind: "tokens", item: sizeOrder }],
    ]);
  });

  it("marks elements whose type allows null as nillable", async () => {
    const project = await createTestProject({
      "nil.ts": `
export interface Nil {
  a: string | null;
  b?: number | null;
  c: (string | null)[];
  d: string;
}`,
    });
    const { model, diagnostics } = project.withProgram(["nil.ts"], (program) =>
      extractModel(program),
    );
    expect(diagnostics).toEqual([]);
    expect(
      model.types[0]?.fields.map((field) => field.kind === "element" && field.nillable),
    ).toEqual([true, true, true, false]);
    expectTypeOf<ElementField["nillable"]>().toEqualTypeOf<boolean>();
  });

  it("tells a union member's kind from its element name", async () => {
    const project = await createTestProject({
      "kinds.ts": `
export interface Holder {
  items: (Plain | Named)[];
}
export interface Plain {
  /** @xmlKind */
  kind: "plain";
}
/** @xmlNamespace urn:n n */
export interface Named {
  /** @xmlKind item */
  kind: "n:item";
}`,
    });
    const { model, diagnostics } = project.withProgram(["kinds.ts"], (program) =>
      extractModel(program),
    );
    expect(diagnostics).toEqual([]);
    expect(fieldNamed(typeNamed(model, "Holder"), "items")).toMatchObject({
      kind: "choice",
      members: [
        { typeName: "Plain", kind: "plain", xmlName: "plain", namespace: undefined },
        {
          typeName: "Named",
          kind: "n:item",
          xmlName: "item",
          namespace: { uri: "urn:n", prefix: "n" },
        },
      ],
    });
    expect(fieldNamed(typeNamed(model, "Named"), "kind")).toMatchObject({
      kind: "kind",
      value: "n:item",
      xmlName: "item",
    });
    expectTypeOf<ChoiceMember["kind"]>().toEqualTypeOf<string>();
    expectTypeOf<KindField["xmlName"]>().toEqualTypeOf<string>();
  });

  it("has public types for the model", () => {
    expectTypeOf<ExtractModelResult["model"]>().toEqualTypeOf<DocumentModel>();
    expectTypeOf<TypeModel["annotations"]>().toEqualTypeOf<readonly Annotation[]>();
    expectTypeOf<AliasModel["doc"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<FieldModel["declaredBy"]>().toEqualTypeOf<string>();
    expectTypeOf<FieldModel["alias"]>().toEqualTypeOf<string | undefined>();
  });
});

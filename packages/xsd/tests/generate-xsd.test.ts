import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fastXmlParserAdapter } from "@xmlez/adapter-fast-xml-parser";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  formatAttributes,
  formatContent,
  generateXsdFromFiles,
  parseAttributes,
  parseContent,
  loadSchemaSet,
  type GeneratedSchema,
  type GenerateXsdResult,
  type Schema,
  type SchemaSet,
} from "@xmlez/xsd";

const TEMP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".tmp");

/** Writes `source` as a module and generates schemas from it. */
async function generateFrom(source: string): Promise<GenerateXsdResult> {
  await mkdir(TEMP_ROOT, { recursive: true });
  const dir = await mkdtemp(path.join(TEMP_ROOT, "xsd-"));
  const file = path.join(dir, "model.ts");
  await writeFile(file, source);
  return generateXsdFromFiles({ files: [file], adapter: fastXmlParserAdapter });
}

/** Loads generated documents as a schema set, from memory. */
async function load(documents: readonly GeneratedSchema[]): Promise<SchemaSet> {
  const [main] = documents;
  if (main === undefined) {
    throw new Error("no documents");
  }
  const files = new Map(documents.map((document) => [document.location, document.xml]));
  return loadSchemaSet(main.location, {
    adapter: fastXmlParserAdapter,
    load: (location) => {
      const xml = files.get(location);
      return xml === undefined ? Promise.reject(new Error(`no ${location}`)) : Promise.resolve(xml);
    },
  });
}

const LIBRARY = `
/**
 * A library.
 *
 * @xmlRoot library
 * @xmlNamespace urn:lib lib
 */
export interface Library extends LibraryType {
  /** @xmlKind */
  kind: "library";
}

/** @xmlNamespace urn:lib lib */
export interface LibraryType {
  /** @xmlAttribute */
  name: string;
  book?: Book[];
}

/** @xmlNamespace urn:lib lib */
export interface Book {
  /** @xmlAttribute */
  format?: Format;
  /** The title. */
  title: string;
  pages?: number;
  tags?: Tag[];
}

/** @xmlNamespace urn:lib lib */
export interface Ebook extends Book {
  url: string;
}

export interface Tag {
  /** @xmlKind */
  kind: "tag";
  /** @xmlText */
  value: string;
}

export type Format = "hardcover" | "paperback";
`;

const LIBRARY_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:lib" elementFormDefault="qualified" xmlns:lib="urn:lib">
  <xs:element name="library" type="lib:LibraryType">
    <xs:annotation>
      <xs:documentation>A library.</xs:documentation>
    </xs:annotation>
  </xs:element>
  <xs:complexType name="LibraryType">
    <xs:sequence>
      <xs:element name="book" type="lib:Book" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
    <xs:attribute name="name" type="xs:string" use="required"/>
  </xs:complexType>
  <xs:complexType name="Book">
    <xs:sequence>
      <xs:element name="title" type="xs:string">
        <xs:annotation>
          <xs:documentation>The title.</xs:documentation>
        </xs:annotation>
      </xs:element>
      <xs:element name="pages" type="xs:double" minOccurs="0"/>
      <xs:element name="tags" type="lib:Tag" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
    <xs:attribute name="format" type="lib:Format"/>
  </xs:complexType>
  <xs:complexType name="Ebook">
    <xs:complexContent>
      <xs:extension base="lib:Book">
        <xs:sequence>
          <xs:element name="url" type="xs:string"/>
        </xs:sequence>
      </xs:extension>
    </xs:complexContent>
  </xs:complexType>
  <xs:complexType name="Tag">
    <xs:simpleContent>
      <xs:extension base="xs:string"/>
    </xs:simpleContent>
  </xs:complexType>
  <xs:simpleType name="Format">
    <xs:restriction base="xs:string">
      <xs:enumeration value="hardcover"/>
      <xs:enumeration value="paperback"/>
    </xs:restriction>
  </xs:simpleType>
</xs:schema>
`;

const ANNOTATED = `
/**
 * A test schema.
 *
 * @xsdSchema main.xsd
 * @xsdTargetNamespace urn:m m
 * @xsdPrefix o urn:other
 * @xsdAttributes elementFormDefault=qualified version=1.0
 * @xsdAppinfo main.xsd 2024
 * @xsdImport urn:other other.xsd
 * @xsdElement name=AbstractGroup type=m:AbstractType abstract=true
 * @xsdElement name=label type=xs:string default="no label" doc="A label."
 * @xsdElement name=Extension abstract=true substitutionGroup=m:AbstractGroup
 */
export interface MainSchema {}

/**
 * @xsdComplexType m:AbstractType
 * @xsdAttributes abstract=true
 * @xsdContent sequence(ref m:Extension{0,*})
 */
export interface AbstractType {
  /**
   * @xmlAttribute
   * @xsdAttributeGroup m:idAttributes
   * @xsdAttributes type=xs:ID
   */
  id?: string;
  /**
   * @xmlAttribute
   * @xsdAttributeGroup m:idAttributes
   * @xsdAttributes type=xs:NCName
   */
  targetId?: string;
}

/**
 * @xmlNamespace urn:m m
 * @xsdComplexType m:ThingType
 * @xsdAttributes final=#all
 * @xsdContent sequence(ref m:label{0,1}, choice "Old or new." (ref m:Old{0,1}, ref m:New{0,1}), element icon{0,1}, ref o:foreign{0,1}, any[namespace=##other processContents=lax]{0,*})
 */
export interface ThingType extends AbstractType {
  label?: string;
  /** @xsdAttributes type=m:IconType */
  icon?: IconType;
  /**
   * @xmlAttribute
   * @xsdAttributes type=xs:int default=2
   */
  count?: number;
}

/**
 * @xmlRoot Thing
 * @xmlNamespace urn:m m
 * @xsdElement type=m:ThingType substitutionGroup=m:AbstractGroup
 */
export interface Thing extends ThingType {
  /** @xmlKind */
  kind: "Thing";
}

/** @xsdComplexType m:IconType */
export interface IconType {
  /**
   * @xmlText
   * @xsdAttributes type=xs:anyURI
   */
  value: string;
}

/** @xsdWrapper */
export interface ThingTyped extends ThingType {
  /** @xmlType urn:m m */
  xsiType: "ThingType";
}

/**
 * @xsdSimpleType m:angleType
 * @xsdRestriction xs:double
 * @xsdFacets minInclusive=-90 maxInclusive=90.0
 */
export type AngleType = number;

/** @xsdSimpleType m:modeType */
export type ModeType = "a" | "b";

/**
 * @xsdSimpleType m:statesType
 * @xsdList m:modeType
 */
export type StatesType = readonly ModeType[];

/**
 * @xsdSimpleType m:dateType
 * @xsdUnion xs:date xs:gYear
 */
export type DateType = string;
`;

const ANNOTATED_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:m" version="1.0" elementFormDefault="qualified" xmlns:m="urn:m" xmlns:o="urn:other">
  <xs:annotation>
    <xs:appinfo>main.xsd 2024</xs:appinfo>
    <xs:documentation>A test schema.</xs:documentation>
  </xs:annotation>
  <xs:import namespace="urn:other" schemaLocation="other.xsd"/>
  <xs:element name="AbstractGroup" type="m:AbstractType" abstract="true"/>
  <xs:element name="label" type="xs:string" default="no label">
    <xs:annotation>
      <xs:documentation>A label.</xs:documentation>
    </xs:annotation>
  </xs:element>
  <xs:element name="Extension" substitutionGroup="m:AbstractGroup" abstract="true"/>
  <xs:attributeGroup name="idAttributes">
    <xs:attribute name="id" type="xs:ID"/>
    <xs:attribute name="targetId" type="xs:NCName"/>
  </xs:attributeGroup>
  <xs:complexType name="AbstractType" abstract="true">
    <xs:sequence>
      <xs:element ref="m:Extension" minOccurs="0" maxOccurs="unbounded"/>
    </xs:sequence>
    <xs:attributeGroup ref="m:idAttributes"/>
  </xs:complexType>
  <xs:complexType name="ThingType" final="#all">
    <xs:complexContent>
      <xs:extension base="m:AbstractType">
        <xs:sequence>
          <xs:element ref="m:label" minOccurs="0"/>
          <xs:choice>
            <xs:annotation>
              <xs:documentation>Old or new.</xs:documentation>
            </xs:annotation>
            <xs:element ref="m:Old" minOccurs="0"/>
            <xs:element ref="m:New" minOccurs="0"/>
          </xs:choice>
          <xs:element name="icon" type="m:IconType" minOccurs="0"/>
          <xs:element ref="o:foreign" minOccurs="0"/>
          <xs:any namespace="##other" processContents="lax" minOccurs="0" maxOccurs="unbounded"/>
        </xs:sequence>
        <xs:attribute name="count" type="xs:int" default="2"/>
      </xs:extension>
    </xs:complexContent>
  </xs:complexType>
  <xs:element name="Thing" type="m:ThingType" substitutionGroup="m:AbstractGroup"/>
  <xs:complexType name="IconType">
    <xs:simpleContent>
      <xs:extension base="xs:anyURI"/>
    </xs:simpleContent>
  </xs:complexType>
  <xs:simpleType name="angleType">
    <xs:restriction base="xs:double">
      <xs:minInclusive value="-90"/>
      <xs:maxInclusive value="90.0"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="modeType">
    <xs:restriction base="xs:string">
      <xs:enumeration value="a"/>
      <xs:enumeration value="b"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="statesType">
    <xs:list itemType="m:modeType"/>
  </xs:simpleType>
  <xs:simpleType name="dateType">
    <xs:union memberTypes="xs:date xs:gYear"/>
  </xs:simpleType>
</xs:schema>
`;

describe("generateXsd", () => {
  it("maps annotated types to a schema", async () => {
    const result = await generateFrom(LIBRARY);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents.map((document) => document.location)).toEqual(["lib.xsd"]);
    expect(result.documents[0]?.xml).toBe(LIBRARY_XSD);
  });

  it("follows @xsd* annotations", async () => {
    const result = await generateFrom(ANNOTATED);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents.map((document) => document.location)).toEqual(["main.xsd"]);
    expect(result.documents[0]?.xml).toBe(ANNOTATED_XSD);
  });

  it("writes restrictions, mixed content and inline types as tagged", async () => {
    const result = await generateFrom(`
/**
 * @xsdSchema s.xsd
 * @xsdTargetNamespace urn:s s
 */
export interface SSchema {}

/**
 * @xsdSimpleType s:Wide
 * @xsdRestriction xs:token
 * @xsdEnumeration
 */
export type Wide = "a" | "b";

/**
 * A restriction that adds no facets, so its values are not enumerated again.
 *
 * @xsdSimpleType s:Same
 * @xsdRestriction s:Wide
 */
export type Same = "a" | "b";

/**
 * A note.
 *
 * @xmlRoot note
 * @xmlNamespace urn:s s
 * @xsdElement
 * @xsdAttributes mixed=true
 */
export interface Note {
  /** @xmlKind */
  kind: "note";
  /** @xmlText */
  text?: string;
}
`);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents[0]?.xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:s" xmlns:s="urn:s">
  <xs:element name="note">
    <xs:annotation>
      <xs:documentation>A note.</xs:documentation>
    </xs:annotation>
    <xs:complexType mixed="true"/>
  </xs:element>
  <xs:simpleType name="Wide">
    <xs:restriction base="xs:token">
      <xs:enumeration value="a"/>
      <xs:enumeration value="b"/>
    </xs:restriction>
  </xs:simpleType>
  <xs:simpleType name="Same">
    <xs:annotation>
      <xs:documentation>A restriction that adds no facets, so its values are not enumerated again.</xs:documentation>
    </xs:annotation>
    <xs:restriction base="s:Wide"/>
  </xs:simpleType>
</xs:schema>
`);
  });

  it("writes all groups", async () => {
    const result = await generateFrom(`
/**
 * @xmlRoot a
 * @xsdElement
 * @xsdContent all(element b, element c{0,1})
 */
export interface A {
  /** @xmlKind */
  kind: "a";
  b: string;
  c?: string;
}`);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents[0]?.xml).toContain(`    <xs:complexType>
      <xs:all>
        <xs:element name="b" type="xs:string"/>
        <xs:element name="c" type="xs:string" minOccurs="0"/>
      </xs:all>
    </xs:complexType>`);
  });

  it("writes nillable for elements whose type allows null", async () => {
    const result = await generateFrom(`
/** @xmlRoot a */
export interface A {
  b: string | null;
  c?: (number | null)[];
  /** @xsdAttributes nillable=false */
  d: string | null;
  e: string;
}`);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents[0]?.xml).toContain(`    <xs:sequence>
      <xs:element name="b" type="xs:string" nillable="true"/>
      <xs:element name="c" type="xs:double" minOccurs="0" maxOccurs="unbounded" nillable="true"/>
      <xs:element name="d" type="xs:string" nillable="false"/>
      <xs:element name="e" type="xs:string"/>
    </xs:sequence>`);
  });

  it("writes local elements described in @xsdContent", async () => {
    const result = await generateFrom(`
/**
 * @xmlRoot a
 * @xsdElement
 * @xsdContent sequence(element b, element extra[type=xs:int default=2 doc="Not in TypeScript."]{0,1})
 */
export interface A {
  /** @xmlKind */
  kind: "a";
  b: string;
}`);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents[0]?.xml).toContain(`        <xs:element name="b" type="xs:string"/>
        <xs:element name="extra" type="xs:int" minOccurs="0" default="2">
          <xs:annotation>
            <xs:documentation>Not in TypeScript.</xs:documentation>
          </xs:annotation>
        </xs:element>`);
  });

  it("writes global attributes, attribute groups and inline simple types", async () => {
    const result = await generateFrom(`
/**
 * @xsdSchema g.xsd
 * @xsdTargetNamespace urn:g g
 * @xsdAttribute name=lang simpleType=LangValue doc="A language."
 * @xsdAttribute name=base type=xs:anyURI
 */
export interface GSchema {}

/**
 * Attributes for everything.
 *
 * @xsdAttributeGroupDef g:common
 */
export interface Common {
  /**
   * @xmlAttribute
   * @xsdAttributes ref=g:lang
   */
  lang?: string;
  /**
   * @xmlAttribute
   * @xsdAttributes simpleType=Size
   */
  size?: "s" | "m";
}

/**
 * @xsdAnonymous
 * @xsdUnion xs:language
 * @xsdUnionMember Empty
 */
export type LangValue = string;

/**
 * @xsdAnonymous
 * @xsdRestriction xs:string
 * @xsdEnumeration
 */
export type Empty = "";

/**
 * @xsdAnonymous
 * @xsdRestriction xs:token
 * @xsdEnumeration
 */
export type Size = "s" | "m";

/**
 * @xsdSimpleType g:dates
 * @xsdList xs:date
 */
export type Dates = readonly string[];

/**
 * @xsdSimpleType g:codes
 * @xsdListItem Size
 */
export type Codes = readonly Size[];
`);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents[0]?.xml).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:g" xmlns:g="urn:g">
  <xs:attribute name="lang">
    <xs:annotation>
      <xs:documentation>A language.</xs:documentation>
    </xs:annotation>
    <xs:simpleType>
      <xs:union memberTypes="xs:language">
        <xs:simpleType>
          <xs:restriction base="xs:string">
            <xs:enumeration value=""/>
          </xs:restriction>
        </xs:simpleType>
      </xs:union>
    </xs:simpleType>
  </xs:attribute>
  <xs:attribute name="base" type="xs:anyURI"/>
  <xs:attributeGroup name="common">
    <xs:annotation>
      <xs:documentation>Attributes for everything.</xs:documentation>
    </xs:annotation>
    <xs:attribute ref="g:lang"/>
    <xs:attribute name="size">
      <xs:simpleType>
        <xs:restriction base="xs:token">
          <xs:enumeration value="s"/>
          <xs:enumeration value="m"/>
        </xs:restriction>
      </xs:simpleType>
    </xs:attribute>
  </xs:attributeGroup>
  <xs:simpleType name="dates">
    <xs:list itemType="xs:date"/>
  </xs:simpleType>
  <xs:simpleType name="codes">
    <xs:list>
      <xs:simpleType>
        <xs:restriction base="xs:token">
          <xs:enumeration value="s"/>
          <xs:enumeration value="m"/>
        </xs:restriction>
      </xs:simpleType>
    </xs:list>
  </xs:simpleType>
</xs:schema>
`);
  });

  it("reports annotations it cannot read", async () => {
    const result = await generateFrom(`
/**
 * @xmlRoot a
 * @xsdContent sequence(ref
 * @xsdAttributes colour=red
 */
export interface A {
  /**
   * @xmlAttribute
   * @xsdAttributes type=q:Missing
   */
  b: string;
}`);
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'type A: unknown attribute "colour"',
      'type A, attribute b: unknown prefix "q" in "q:Missing"',
      'type A: @xsdContent: Expected a name after "ref" but found the end',
    ]);
  });

  it("writes a restriction of simple content from tags", async () => {
    const result = await generateFrom(`
/** @xmlNamespace urn:t t */
export interface Code {
  /** @xmlAttribute */
  space?: string;
  /** @xmlAttribute */
  lang?: string;
  /** @xmlText */
  value: string;
}

/**
 * @xmlNamespace urn:t t
 * @xsdRestriction t:Code
 * @xsdFacets maxLength=5
 * @xsdFacets enumeration="a b"
 * @xsdProhibited name=lang
 */
export interface Short extends Code {
  /** @xmlAttribute */
  space: string;
}`);
    expect(result.diagnostics).toEqual([]);
    expect(result.documents[0]?.xml).toContain(`<xs:complexType name="Short">
    <xs:simpleContent>
      <xs:restriction base="t:Code">
        <xs:maxLength value="5"/>
        <xs:enumeration value="a b"/>
        <xs:attribute name="space" type="xs:string" use="required"/>
        <xs:attribute name="lang" use="prohibited"/>
      </xs:restriction>
    </xs:simpleContent>
  </xs:complexType>`);
  });

  it("reports tags of a restriction that it cannot write", async () => {
    const result = await generateFrom(`
/**
 * @xmlNamespace urn:t t
 * @xsdProhibited name=lang
 * @xsdFacets maxLength=5
 * @xsdAttributes simpleType=Inline
 */
export interface Extended extends Base {
  /** @xmlAttribute */
  more?: string;
}

/**
 * @xmlNamespace urn:t t
 * @xsdRestriction t:Elements
 * @xsdFacets maxLength=5
 * @xsdProhibited form=qualified
 */
export interface Fewer extends Elements {}

/** @xmlNamespace urn:t t */
export interface Base {
  /** @xmlText */
  value: string;
}

/** @xmlNamespace urn:t t */
export interface Elements {
  e?: string;
}

/**
 * @xsdAnonymous
 * @maxLength 3
 */
export type Inline = string;`);
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "type Extended: @xsdProhibited needs @xsdRestriction",
      "type Extended: @xsdFacets needs @xsdRestriction and simple content",
      "type Extended: simpleType= needs @xsdRestriction and simple content",
      "type Fewer: @xsdProhibited needs a name or a ref",
      "type Fewer: @xsdFacets needs @xsdRestriction and simple content",
    ]);
    expect(result.documents[0]?.xml).not.toContain("prohibited");
  });

  it("writes schemas that load", async () => {
    const set = await load((await generateFrom(LIBRARY)).documents);
    expect(set.diagnostics).toEqual([]);
    expect([...set.elements.keys()]).toEqual(["{urn:lib}library"]);
    expect([...set.types.keys()]).toEqual([
      "{urn:lib}LibraryType",
      "{urn:lib}Book",
      "{urn:lib}Ebook",
      "{urn:lib}Tag",
      "{urn:lib}Format",
    ]);
  });

  it("has typed results", () => {
    expectTypeOf<GeneratedSchema["schema"]>().toEqualTypeOf<Schema>();
    expectTypeOf<GeneratedSchema["targetNamespace"]>().toEqualTypeOf<string | undefined>();
  });
});

describe("annotation values", () => {
  it("quotes values so that JSDoc keeps them in one tag", () => {
    const value = "one @ two */ three";
    const written = formatAttributes([["doc", value]]);
    expect(written).not.toMatch(/\s@|\*\//);
    expect(parseAttributes(written)).toEqual(new Map([["doc", value]]));
    const content = formatContent({
      kind: "sequence",
      occurs: { min: 1, max: 1 },
      doc: value,
      particles: [],
    });
    expect(content).not.toMatch(/\s@|\*\//);
    const parsed = parseContent(content);
    expect(typeof parsed !== "string" && parsed.kind === "sequence" && parsed.doc).toBe(value);
  });

  it("reads and writes element attributes in content models", () => {
    const text = 'sequence(element a[type=p:T default="x y"]{0,1}, element b)';
    const parsed = parseContent(text);
    expect(parsed).toEqual({
      kind: "sequence",
      occurs: { min: 1, max: 1 },
      doc: undefined,
      particles: [
        {
          kind: "element",
          property: "a",
          attributes: new Map([
            ["type", "p:T"],
            ["default", "x y"],
          ]),
          occurs: { min: 0, max: 1 },
        },
        { kind: "element", property: "b", attributes: new Map(), occurs: { min: 1, max: 1 } },
      ],
    });
    expect(typeof parsed === "string" ? parsed : formatContent(parsed)).toBe(text);
  });
});

describe("@xsdExtension", () => {
  it("writes an extension for a type that repeats its base type's properties", async () => {
    const { documents, diagnostics } = await generateFrom(`
/** @xsdComplexType Base */
export interface Base {
  a: string;
  /** @xmlAttribute */
  k?: string;
}

/**
 * @xsdComplexType Derived
 * @xsdExtension Base
 */
export interface Derived {
  a: readonly string[];
  /**
   * @xsdInherited
   * @xmlAttribute
   */
  k?: string;
  b: string;
}
`);
    expect(diagnostics).toEqual([]);
    const [document] = documents;
    expect(document?.xml).toContain('<xs:extension base="Base">');
    const derived = document?.xml.slice(document.xml.indexOf('name="Derived"')) ?? "";
    expect(derived).toContain('<xs:element name="a"');
    expect(derived).toContain('<xs:element name="b"');
    expect(derived).not.toContain("<xs:attribute");
  });
});

describe("a union with several members for one element", () => {
  it("writes one element, which is nillable when a member is nil", async () => {
    const { documents, diagnostics } = await generateFrom(`
export interface T { p: string }
export interface D extends T { w: string }
export interface A extends T {
  /** @xmlKind */
  kind: "a";
  /** @xmlType */
  xsiType?: "T";
}
export interface AD extends D {
  /** @xmlKind */
  kind: "a";
  /** @xmlType */
  xsiType: "D";
}
export interface ANil {
  /** @xmlKind */
  kind: "a";
  /** @xmlNil */
  nil: true;
}
export interface B {
  /** @xmlKind */
  kind: "b";
  /** @xmlText */
  value: string;
}
/** @xmlRoot r */
export interface R { items: (AD | A | ANil | B)[] }
`);
    expect(diagnostics).toEqual([]);
    const xml = documents[0]?.xml ?? "";
    expect(xml).toMatch(
      /<xs:choice[^>]*>\s*<xs:element name="a" type="A" nillable="true"\/>\s*<xs:element name="b" type="B"\/>\s*<\/xs:choice>/,
    );
    expect(xml).not.toContain("ANil");
  });
});

describe("a union with a nil member and no kinds", () => {
  it.each([
    ["one type", "d: T | TNil", 'name="d" type="T" nillable="true"'],
    ["an array", "d: (T | TNil)[]", 'name="d" type="T" maxOccurs="unbounded" nillable="true"'],
    ["types for xsi:type", "d: A | AD | TNil", 'name="d" type="A" nillable="true"'],
  ])("writes a nillable element: %s", async (_, property, element) => {
    const { documents, diagnostics } = await generateFrom(`
export interface T {
  /** @xmlAttribute */
  why?: string;
}
export interface A extends T {
  /** @xmlType */
  xsiType?: "A";
}
export interface AD extends T {
  /** @xmlType */
  xsiType: "AD";
}
export interface TNil {
  /** @xmlNil */
  nil: true;
  /** @xmlAttribute */
  why?: string;
}
/** @xmlRoot r */
export interface R { ${property} }
`);
    expect(diagnostics).toEqual([]);
    const xml = documents[0]?.xml ?? "";
    expect(xml).toContain(`<xs:element ${element}/>`);
    expect(xml).not.toContain("TNil");
  });
});

describe("integers", () => {
  it("writes a bigint and an @xmlInteger number as an integer type", async () => {
    const { documents, diagnostics } = await generateFrom(`
/** @minimum 1 */
export type Id = bigint;
/** @xmlRoot r */
export interface R {
  /** @xmlAttribute */
  a: bigint;
  /** @minimum 0 */
  b: bigint;
  /** @xmlInteger */
  c: number;
  /**
   * @xmlInteger
   * @minimum -128
   * @maximum 127
   */
  d: number;
  e: bigint | "all";
  /** @xmlInteger */
  f: number | "all";
  /** @xmlTokens */
  g: bigint[];
  /** @xmlTokens @xmlInteger */
  h: number[];
  i: Id;
  j: number;
}
`);
    expect(diagnostics).toEqual([]);
    const xml = documents[0]?.xml ?? "";
    const element = (name: string): string =>
      new RegExp(`<xs:element name="${name}"(?:[^>]*/>|.*?</xs:element>)`, "s").exec(xml)?.[0] ??
      "";
    expect(xml).toMatch(/<xs:attribute name="a" type="xs:integer"/);
    expect(element("b")).toContain('type="xs:nonNegativeInteger"');
    expect(element("c")).toContain('type="xs:integer"');
    expect(element("d")).toContain('type="xs:byte"');
    for (const name of ["e", "f"]) {
      expect(element(name)).toContain('<xs:union memberTypes="xs:integer">');
    }
    for (const name of ["g", "h"]) {
      expect(element(name)).toContain('<xs:list itemType="xs:integer"/>');
    }
    expect(element("i")).toContain('type="Id"');
    expect(xml).toMatch(/<xs:simpleType name="Id">\s*<xs:restriction base="xs:positiveInteger"\/>/);
    expect(element("j")).toContain('type="xs:double"');
  });
});

describe("decimals", () => {
  it("writes an @xmlDecimal string as xs:decimal", async () => {
    const { documents, diagnostics } = await generateFrom(`
/** @xmlRoot r */
export interface R {
  /** @xmlAttribute @xmlDecimal */
  a: string;
  /**
   * @xmlDecimal
   * @default "1.50"
   */
  b: string;
  /** @xmlTokens @xmlDecimal */
  c: string[];
  /**
   * @xmlDecimal
   * @minimum 0
   * @multipleOf 0.01
   * @pattern ^[0-9.]+$
   */
  d: string;
  e: Text;
  f: string;
}
export interface Text {
  /** @xmlText @xmlDecimal */
  value: string;
  /** @xmlAttribute */
  unit: string;
}
`);
    expect(diagnostics).toEqual([]);
    const xml = documents[0]?.xml ?? "";
    const element = (name: string): string =>
      new RegExp(`<xs:element name="${name}"(?:[^>]*/>|.*?</xs:element>)`, "s").exec(xml)?.[0] ??
      "";
    expect(xml).toMatch(/<xs:attribute name="a" type="xs:decimal"/);
    expect(element("b")).toContain('type="xs:decimal"');
    expect(element("b")).toContain('default="1.50"');
    expect(element("c")).toContain('<xs:list itemType="xs:decimal"/>');
    expect(element("d")).toContain('<xs:restriction base="xs:decimal">');
    for (const facet of [
      '<xs:minInclusive value="0"/>',
      '<xs:fractionDigits value="2"/>',
      '<xs:pattern value="[0-9.]+"/>',
    ]) {
      expect(element("d")).toContain(facet);
    }
    expect(xml).toContain('<xs:extension base="xs:decimal">');
    expect(element("f")).toContain('type="xs:string"');
  });

  it("reports a length, which a decimal does not have", async () => {
    const { diagnostics } = await generateFrom(`
/** @xmlRoot r */
export interface R {
  /**
   * @xmlDecimal
   * @maxLength 5
   */
  a: string;
}
`);
    expect(diagnostics.map((diagnostic) => JSON.stringify(diagnostic)).join()).toContain(
      "@minLength and @maxLength cannot be written for a decimal",
    );
  });
});

/**
 * The cases: a schema, its root element, documents that are valid, and some that are not.
 *
 * Each of the small ones is about one thing that schemas do. The real ones are
 * fixtures of our own tests.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';

/** A schema for the namespace `urn:a`, whose prefix is `a`. */
function schema(content, attributes = 'elementFormDefault="qualified"') {
  return `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:a="urn:a" targetNamespace="urn:a" ${attributes}>${content}</xs:schema>`;
}

/** A root element `r` with a type of its own. */
function rootWith(content, attributes = "") {
  return `<xs:element name="r"><xs:complexType ${attributes}>${content}</xs:complexType></xs:element>`;
}

const small = {
  "sequence and attributes": {
    schema: schema(
      rootWith(
        `<xs:sequence><xs:element name="item" type="xs:string" maxOccurs="unbounded"/><xs:element name="price" type="xs:decimal"/><xs:element name="note" type="xs:string" minOccurs="0"/></xs:sequence><xs:attribute name="id" type="xs:int" use="required"/>`,
      ),
    ),
    valid: [
      '<r xmlns="urn:a" id="3"><item>x</item><price>1.50</price></r>',
      '<a:r xmlns:a="urn:a" id="3"><a:item>x</a:item><a:item>y &amp; z</a:item><a:price>2</a:price><a:note>n</a:note></a:r>',
    ],
    invalid: {
      "a missing element": '<r xmlns="urn:a" id="3"><item>x</item></r>',
      "a missing attribute": '<r xmlns="urn:a"><item>x</item><price>1</price></r>',
      "a wrong number": '<r xmlns="urn:a" id="3"><item>x</item><price>cheap</price></r>',
      "an unknown element": '<r xmlns="urn:a" id="3"><item>x</item><price>1</price><other/></r>',
      "an unknown attribute": '<r xmlns="urn:a" id="3" b="1"><item>x</item><price>1</price></r>',
      "a wrong order": '<r xmlns="urn:a" id="3"><price>1</price><item>x</item></r>',
      "another namespace": '<r xmlns="urn:b" id="3"><item>x</item><price>1</price></r>',
    },
  },
  facets: {
    schema: schema(
      `${rootWith('<xs:sequence><xs:element name="code" type="a:Code"/><xs:element name="size" type="a:Size"/><xs:element name="count" type="a:Count"/></xs:sequence>')}<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{3}"/></xs:restriction></xs:simpleType><xs:simpleType name="Size"><xs:restriction base="xs:string"><xs:enumeration value="small"/><xs:enumeration value="large"/></xs:restriction></xs:simpleType><xs:simpleType name="Count"><xs:restriction base="xs:int"><xs:maxInclusive value="9"/></xs:restriction></xs:simpleType>`,
    ),
    valid: ['<r xmlns="urn:a"><code>ABC</code><size>large</size><count>9</count></r>'],
    invalid: {
      "an unknown enumeration":
        '<r xmlns="urn:a"><code>ABC</code><size>big</size><count>9</count></r>',
      "a pattern": '<r xmlns="urn:a"><code>abc</code><size>large</size><count>9</count></r>',
      "a maximum": '<r xmlns="urn:a"><code>ABC</code><size>large</size><count>10</count></r>',
    },
  },
  "repeated choice": {
    schema: schema(
      rootWith(
        '<xs:choice maxOccurs="unbounded"><xs:element name="p" type="xs:string"/><xs:element name="n" type="xs:int"/></xs:choice>',
      ),
    ),
    valid: ['<r xmlns="urn:a"><p>x</p><n>1</n><p>y</p><p>z</p><n>2</n></r>'],
  },
  "element twice in a sequence": {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="p" type="xs:string"/><xs:element name="n" type="xs:int"/><xs:element name="p" type="xs:string"/></xs:sequence>',
      ),
    ),
    valid: ['<r xmlns="urn:a"><p>x</p><n>1</n><p>y</p></r>'],
  },
  "mixed content": {
    schema: schema(
      rootWith(
        '<xs:choice minOccurs="0" maxOccurs="unbounded"><xs:element name="b" type="xs:string"/><xs:element name="i" type="xs:string"/></xs:choice>',
        'mixed="true"',
      ),
    ),
    valid: ['<r xmlns="urn:a">one <b>two</b> three <i>four</i> five</r>'],
  },
  "substitution group": {
    schema: schema(
      `${rootWith('<xs:sequence><xs:element ref="a:shape" maxOccurs="unbounded"/></xs:sequence>')}<xs:element name="shape" type="a:Shape" abstract="true"/><xs:element name="circle" type="a:Circle" substitutionGroup="a:shape"/><xs:element name="square" type="a:Square" substitutionGroup="a:shape"/><xs:complexType name="Shape"><xs:attribute name="id" type="xs:string"/></xs:complexType><xs:complexType name="Circle"><xs:complexContent><xs:extension base="a:Shape"><xs:sequence><xs:element name="radius" type="xs:int"/></xs:sequence></xs:extension></xs:complexContent></xs:complexType><xs:complexType name="Square"><xs:complexContent><xs:extension base="a:Shape"><xs:sequence><xs:element name="side" type="xs:int"/></xs:sequence></xs:extension></xs:complexContent></xs:complexType>`,
    ),
    valid: [
      '<r xmlns="urn:a"><circle id="c"><radius>1</radius></circle><square id="s"><side>2</side></square><circle><radius>3</radius></circle></r>',
    ],
  },
  "xsi:type": {
    schema: schema(
      `${rootWith('<xs:sequence><xs:element name="e" type="a:Base" maxOccurs="unbounded"/></xs:sequence>')}<xs:complexType name="Base"><xs:sequence><xs:element name="x" type="xs:int"/></xs:sequence></xs:complexType><xs:complexType name="More"><xs:complexContent><xs:extension base="a:Base"><xs:sequence><xs:element name="y" type="xs:int"/></xs:sequence></xs:extension></xs:complexContent></xs:complexType>`,
    ),
    valid: [
      `<r xmlns="urn:a" ${XSI}><e><x>1</x></e><e xsi:type="More"><x>2</x><y>3</y></e></r>`,
      `<q:r xmlns:q="urn:a" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"><q:e i:type="q:More"><q:x>2</q:x><q:y>3</q:y></q:e></q:r>`,
    ],
  },
  nillable: {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="n" type="xs:int" nillable="true" maxOccurs="unbounded"/></xs:sequence>',
      ),
    ),
    valid: [`<r xmlns="urn:a" ${XSI}><n>1</n><n xsi:nil="true"/><n>2</n></r>`],
  },
  wildcards: {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="n" type="xs:int"/><xs:any namespace="##other" processContents="lax" minOccurs="0" maxOccurs="unbounded"/></xs:sequence><xs:anyAttribute namespace="##other" processContents="lax"/>',
      ),
    ),
    valid: [
      '<r xmlns="urn:a" xmlns:o="urn:o" o:k="v"><n>1</n><o:x id="7"><o:y>deep</o:y></o:x><o:z>last</o:z></r>',
    ],
  },
  "recursive type": {
    schema: schema(
      '<xs:element name="r" type="a:Node"/><xs:complexType name="Node"><xs:sequence><xs:element name="node" type="a:Node" minOccurs="0" maxOccurs="unbounded"/></xs:sequence><xs:attribute name="id" type="xs:string"/></xs:complexType>',
    ),
    valid: ['<r xmlns="urn:a" id="1"><node id="2"><node id="3"/></node><node id="4"/></r>'],
  },
  "lists and unions": {
    schema: schema(
      `${rootWith('<xs:sequence><xs:element name="l"><xs:simpleType><xs:list itemType="xs:int"/></xs:simpleType></xs:element><xs:element name="u" type="a:U" maxOccurs="unbounded"/></xs:sequence>')}<xs:simpleType name="U"><xs:union><xs:simpleType><xs:restriction base="xs:int"/></xs:simpleType><xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="none"/></xs:restriction></xs:simpleType></xs:union></xs:simpleType>`,
    ),
    valid: ['<r xmlns="urn:a"><l>1 2 3</l><u>5</u><u>none</u></r>'],
  },
  "long numbers": {
    // For the libraries that have an option for them.
    isPrecise: true,
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="i" type="xs:integer"/><xs:element name="d" type="xs:decimal"/></xs:sequence>',
      ),
    ),
    valid: ['<r xmlns="urn:a"><i>12345678901234567890</i><d>1234567890.12345678901</d></r>'],
  },
  "empty values": {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="s" type="xs:string" maxOccurs="unbounded"/><xs:element name="o" type="xs:string" minOccurs="0"/></xs:sequence><xs:attribute name="k" type="xs:string"/>',
      ),
    ),
    valid: ['<r xmlns="urn:a" k=""><s/><s>x</s><s></s><o/></r>'],
  },
  "text that looks like a number": {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="s" type="xs:string" maxOccurs="unbounded"/></xs:sequence>',
      ),
    ),
    // `normal` of the judge takes 007 for 7, so these are values that it leaves alone.
    valid: ['<r xmlns="urn:a"><s>1e3</s><s>0x1F</s><s>+</s></r>'],
  },
  groups: {
    schema: schema(
      `${rootWith('<xs:sequence><xs:group ref="a:G" maxOccurs="unbounded"/></xs:sequence><xs:attributeGroup ref="a:A"/>')}<xs:group name="G"><xs:sequence><xs:element name="k" type="xs:string"/><xs:element name="v" type="xs:int"/></xs:sequence></xs:group><xs:attributeGroup name="A"><xs:attribute name="x" type="xs:int"/><xs:attribute name="y" type="xs:boolean"/></xs:attributeGroup>`,
    ),
    valid: ['<r xmlns="urn:a" x="1" y="true"><k>a</k><v>1</v><k>b</k><v>2</v></r>'],
  },
  "unqualified elements": {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="n" type="xs:int"/><xs:element ref="a:q"/></xs:sequence>',
      ) + '<xs:element name="q" type="xs:string"/>',
      "",
    ),
    valid: ['<a:r xmlns:a="urn:a"><n>1</n><a:q>x</a:q></a:r>'],
  },
  "text with attributes": {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="p" maxOccurs="unbounded"><xs:complexType><xs:simpleContent><xs:extension base="xs:decimal"><xs:attribute name="unit" type="xs:string" use="required"/></xs:extension></xs:simpleContent></xs:complexType></xs:element></xs:sequence>',
      ),
    ),
    valid: ['<r xmlns="urn:a"><p unit="m">1.5</p><p unit="km">2</p></r>'],
  },
  dates: {
    schema: schema(
      rootWith(
        '<xs:sequence><xs:element name="t" type="xs:dateTime"/><xs:element name="d" type="xs:date"/><xs:element name="p" type="xs:duration"/></xs:sequence>',
      ),
    ),
    valid: ['<r xmlns="urn:a"><t>2026-12-24T10:00:00Z</t><d>2026-12-24</d><p>P1DT2H</p></r>'],
  },
};

const GPX = "http://www.topografix.com/GPX/1/1";
const real = {
  "GPX 1.1": {
    file: "gpx.xsd",
    root: { uri: GPX, name: "gpx" },
    valid: [
      `<gpx xmlns="${GPX}" version="1.1" creator="c"><metadata><name>n</name><time>2026-12-24T10:00:00Z</time></metadata><wpt lat="1.5" lon="-2.25"><ele>3</ele><name>w</name><extensions><x:hr xmlns:x="urn:x">90</x:hr></extensions></wpt><trk><name>t</name><trkseg><trkpt lat="1" lon="2"><ele>4</ele></trkpt><trkpt lat="3" lon="4"/></trkseg></trk></gpx>`,
    ],
  },
  "Maven 4.0.0": {
    file: "maven-4.0.0.xsd",
    root: { uri: "http://maven.apache.org/POM/4.0.0", name: "project" },
    valid: [
      '<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>g</groupId><artifactId>a</artifactId><version>1.0-x</version><properties><java.version>21</java.version></properties><dependencies><dependency><groupId>d</groupId><artifactId>e</artifactId><optional>true</optional></dependency></dependencies></project>',
    ],
  },
  Sitemap: {
    file: "sitemap.xsd",
    root: { uri: "http://www.sitemaps.org/schemas/sitemap/0.9", name: "urlset" },
    valid: [
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/</loc><lastmod>2026-12-24</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url><url><loc>https://example.com/b</loc></url></urlset>',
    ],
  },
};

/** The cases, with the schemas of the real ones read from the fixtures. */
export function casesOf() {
  const fixtures = process.env.XMLEZ_FIXTURES;
  return [
    ...Object.entries(small).map(([name, entry]) => ({
      name,
      root: { uri: "urn:a", name: "r" },
      invalid: {},
      ...entry,
    })),
    ...Object.entries(real).map(([name, { file, ...entry }]) => ({
      name,
      invalid: {},
      ...entry,
      schema: readFileSync(path.join(fixtures, file), "utf8"),
    })),
  ];
}

/** The case that speed and size are measured with. */
export const MEASURED = "GPX 1.1";

/** A track of 10,000 points, about 1.3 MB. */
export function largeDocument() {
  const points = Array.from({ length: 10_000 }, (_, index) => {
    const place = `lat="${(47 + index / 1e5).toFixed(5)}" lon="${(8 + index / 1e5).toFixed(5)}"`;
    const time = new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString();
    return `<trkpt ${place}><ele>${400 + (index % 50)}</ele><time>${time}</time><name>p${index}</name></trkpt>`;
  });
  return `<gpx xmlns="${GPX}" version="1.1" creator="c"><trk><name>t</name><trkseg>${points.join("")}</trkseg></trk></gpx>`;
}

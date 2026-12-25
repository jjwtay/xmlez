import { describe, expect, it } from "vitest";

import { convert, errorOf } from "./helpers.js";

const XLINK = 'xmlns:xlink CDATA #FIXED "http://www.w3.org/1999/xlink"';

const lists = (first: string, second: string): Promise<string | undefined> =>
  convert(
    `<!ELEMENT a EMPTY><!ELEMENT b EMPTY><!ATTLIST a ${XLINK} xlink:show ${first} #IMPLIED>
<!ATTLIST b xlink:show ${second} #IMPLIED>`,
  ).then(({ documents }) => documents[1]?.xml.replaceAll(/\s+/g, " "));

describe("namespaces", () => {
  it("come from the defaults of xmlns attributes, with a document for each", async () => {
    const { documents, diagnostics } = await convert(
      `<!ELEMENT a (xlink:b)><!ELEMENT xlink:b EMPTY>
<!ATTLIST a xmlns CDATA #FIXED "urn:a" ${XLINK} xlink:href CDATA #REQUIRED>`,
    );
    expect(diagnostics).toEqual([]);
    expect(documents.map(({ location, targetNamespace }) => [location, targetNamespace])).toEqual([
      ["main.xsd", "urn:a"],
      ["main.xlink.xsd", "http://www.w3.org/1999/xlink"],
    ]);
    expect(documents[0]?.xml)
      .toContain(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:a"
    xmlns:xlink="http://www.w3.org/1999/xlink" targetNamespace="urn:a">
  <xs:import namespace="http://www.w3.org/1999/xlink" schemaLocation="main.xlink.xsd"/>
  <xs:element name="a">
    <xs:complexType>
      <xs:sequence>
        <xs:element ref="xlink:b"/>
      </xs:sequence>
      <xs:attribute ref="xlink:href" use="required"/>
    </xs:complexType>
  </xs:element>
</xs:schema>`);
    expect(documents[1]?.xml).toContain('  <xs:attribute name="href" type="xs:string"/>\n');
    expect(documents[1]?.xml).toContain('  <xs:element name="b">');
  });

  it("refers to elements without a namespace from another document", async () => {
    const { documents } = await convert(
      '<!ELEMENT a (p:b)><!ELEMENT p:b (a?)><!ATTLIST a xmlns:p CDATA #FIXED "urn:p">',
    );
    expect(documents[1]?.xml).toContain('  <xs:import schemaLocation="main.xsd"/>');
    expect(documents[1]?.xml).toContain('<xs:element ref="a" minOccurs="0"/>');
  });

  it("knows xml, without an attribute for it", async () => {
    const { documents } = await convert("<!ELEMENT a EMPTY><!ATTLIST a xml:lang NMTOKEN #IMPLIED>");
    expect(documents[1]?.location).toBe("main.xml.xsd");
    expect(documents[1]?.targetNamespace).toBe("http://www.w3.org/XML/1998/namespace");
    expect(documents[0]?.xml).not.toContain("xmlns:xml=");
  });

  it("come from the options first", async () => {
    const { documents } = await convert(
      '<!ELEMENT a (p:b)><!ELEMENT p:b EMPTY><!ATTLIST a xmlns CDATA "urn:x" xmlns:p CDATA "urn:y">',
      { namespace: "urn:a", namespaces: { p: "urn:p" } },
    );
    expect(documents.map(({ targetNamespace }) => targetNamespace)).toEqual(["urn:a", "urn:p"]);
    const none = await convert('<!ELEMENT a EMPTY><!ATTLIST a xmlns CDATA "urn:x">', {
      namespace: "",
    });
    expect(none.documents.map(({ targetNamespace }) => targetNamespace)).toEqual([undefined]);
  });

  it("have to be known for each prefix", async () => {
    const error = await errorOf("<!ELEMENT a EMPTY>\n <!ELEMENT p:b EMPTY>");
    expect(error.message).toBe(
      'The namespace of the prefix "p" is not known: give it in the option namespaces (main.dtd, line 2, column 2)',
    );
  });

  it("puts elements that all have a prefix in the first document", async () => {
    const { documents } = await convert(
      `<!ELEMENT x:a (x:b)><!ELEMENT x:b EMPTY><!ATTLIST x:a xmlns:x CDATA #FIXED "urn:x">`,
    );
    expect(documents.map(({ location, targetNamespace }) => [location, targetNamespace])).toEqual([
      ["main.xsd", "urn:x"],
    ]);
    expect(documents[0]?.xml).toContain('<xs:element ref="x:b"/>');
  });

  it("warns about more than one default namespace", async () => {
    const { diagnostics, documents } = await convert(
      '<!ELEMENT a EMPTY><!ELEMENT b EMPTY><!ATTLIST a xmlns CDATA "urn:a"><!ATTLIST b xmlns CDATA "urn:b">',
    );
    expect(diagnostics.map(({ message }) => message)).toEqual([
      "The DTD has more than one default namespace (urn:a, urn:b): all elements without a prefix are put in the first",
    ]);
    expect(documents).toHaveLength(1);
  });

  it("does not mix up prefixes with those of the schema", async () => {
    const other = await convert(
      '<!ELEMENT a (xs:b, t:c)><!ELEMENT xs:b EMPTY><!ELEMENT t:c EMPTY><!ATTLIST a xmlns CDATA "urn:a" xmlns:xs CDATA "urn:b" xmlns:t CDATA "urn:c">',
    );
    expect(other.documents.map(({ location }) => location)).toEqual([
      "main.xsd",
      "main.xs.xsd",
      "main.t.xsd",
    ]);
    const head = /<xs:schema[^>]*>/.exec(other.documents[0]?.xml ?? "")?.[0] ?? "";
    const names = [...head.matchAll(/xmlns:(\w+)="([^"]*)"/g)].map(([, name, uri]) => [name, uri]);
    expect(names).toContainEqual(["xs", "http://www.w3.org/2001/XMLSchema"]);
    expect(names).toContainEqual(["t", "urn:c"]);
    expect(new Set(names.map(([name]) => name)).size).toBe(names.length);
    expect(names.map(([, uri]) => uri)).toEqual([
      "http://www.w3.org/2001/XMLSchema",
      "urn:a",
      "urn:b",
      "urn:c",
    ]);

    const schema = await convert(
      '<!ELEMENT xsd:a (xsd:a?)><!ATTLIST xsd:a xmlns:xsd CDATA "http://www.w3.org/2001/XMLSchema">',
    );
    expect(schema.documents[0]?.xml).toContain(
      `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
    targetNamespace="http://www.w3.org/2001/XMLSchema">`,
    );
    expect(schema.documents[0]?.xml).toContain('<xs:element ref="xs:a" minOccurs="0"/>');
  });

  it("gives an attribute with other values elsewhere all of them, or a string", async () => {
    expect(await lists("(new|other)", "(embed|new)")).toContain(
      '<xs:enumeration value="new"/> <xs:enumeration value="other"/> <xs:enumeration value="embed"/> </xs:restriction>',
    );
    expect(await lists("(new)", "NMTOKEN")).toContain(
      '<xs:attribute name="show" type="xs:string"/>',
    );
    expect(await lists("ID", "ID")).toContain('<xs:attribute name="show" type="xs:ID"/>');
  });
});

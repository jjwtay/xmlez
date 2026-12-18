/** A schema using XSD 1.0 constructs only, written with a given prefix for the XSD namespace. */
export function librarySchema(prefix: "xs" | "xsd" | ""): string {
  const p = prefix === "" ? "" : `${prefix}:`;
  const declaration =
    prefix === ""
      ? `xmlns="http://www.w3.org/2001/XMLSchema"`
      : `xmlns:${prefix}="http://www.w3.org/2001/XMLSchema"`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<${p}schema ${declaration}
    xmlns:lib="urn:example:library"
    targetNamespace="urn:example:library"
    elementFormDefault="qualified">
  <${p}annotation>
    <${p}documentation xml:lang="en">A <b>library</b> catalogue.</${p}documentation>
  </${p}annotation>
  <${p}import namespace="urn:example:common" schemaLocation="common.xsd"/>
  <${p}element name="library" type="lib:Library"/>
  <${p}complexType name="Library">
    <${p}sequence>
      <${p}element name="book" type="lib:Book" minOccurs="0" maxOccurs="unbounded"/>
    </${p}sequence>
    <${p}attribute name="name" type="${p}string" use="required"/>
  </${p}complexType>
  <${p}complexType name="Book">
    <${p}sequence>
      <${p}element name="title" type="${p}string"/>
      <${p}choice>
        <${p}element name="author" type="${p}string" maxOccurs="unbounded"/>
        <${p}element name="editor" type="${p}string"/>
      </${p}choice>
      <${p}any namespace="##other" processContents="lax" minOccurs="0"/>
    </${p}sequence>
    <${p}attribute name="isbn" type="lib:Isbn"/>
    <${p}attributeGroup ref="lib:Audit"/>
    <${p}anyAttribute namespace="##other"/>
  </${p}complexType>
  <${p}simpleType name="Isbn">
    <${p}restriction base="${p}string">
      <${p}pattern value="[0-9]{13}"/>
      <${p}length value="13"/>
    </${p}restriction>
  </${p}simpleType>
  <${p}simpleType name="Format">
    <${p}restriction base="${p}token">
      <${p}enumeration value="hardcover"/>
      <${p}enumeration value="paperback"/>
    </${p}restriction>
  </${p}simpleType>
  <${p}attributeGroup name="Audit">
    <${p}attribute name="created" type="${p}dateTime"/>
  </${p}attributeGroup>
</${p}schema>`;
}

/** A schema using XSD 1.1-only constructs. */
export const XSD11_SCHEMA = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
    xpathDefaultNamespace="##targetNamespace" defaultAttributes="Common">
  <xs:override schemaLocation="base.xsd">
    <xs:simpleType name="Code">
      <xs:restriction base="xs:string"/>
    </xs:simpleType>
  </xs:override>
  <xs:defaultOpenContent mode="suffix" appliesToEmpty="true">
    <xs:any processContents="lax"/>
  </xs:defaultOpenContent>
  <xs:complexType name="Range">
    <xs:openContent mode="interleave">
      <xs:any notNamespace="##local"/>
    </xs:openContent>
    <xs:all>
      <xs:element name="min" type="xs:int"/>
      <xs:any notQName="##defined" minOccurs="0"/>
    </xs:all>
    <xs:attribute name="unit" type="xs:string" inheritable="true"/>
    <xs:assert test="min le 10"/>
  </xs:complexType>
  <xs:element name="message" type="xs:anyType">
    <xs:alternative test="@kind = 'text'" type="xs:string"/>
    <xs:alternative type="xs:anyType"/>
  </xs:element>
  <xs:simpleType name="Stamp">
    <xs:restriction base="xs:dateTime">
      <xs:explicitTimezone value="required"/>
      <xs:assertion test="$value lt current-dateTime()"/>
    </xs:restriction>
  </xs:simpleType>
</xs:schema>`;

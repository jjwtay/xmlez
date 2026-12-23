# Published schemas

Schemas other than KML, and documents written by other people and programs.
Each `tests/schema-*.test.ts` generates the parser of one schema, compiles it,
and reads and writes the documents beside the schema: the result must say the
same thing as the original.

| Folder      | Schemas                                                                                                                                   | Documents                                                                                                                                                                                                                                                                                                            |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ubl/`      | [OASIS UBL 2.1](http://docs.oasis-open.org/ubl/os-UBL-2.1/), the `xsdrt` ones, [terms](ubl/LICENSE-OASIS.txt)                             | The examples of the standard, under the same terms                                                                                                                                                                                                                                                                   |
| `office/`   | [ECMA-376](https://ecma-international.org/publications-and-standards/standards/ecma-376/), Transitional, [terms](office/LICENSE-Ecma.txt) | Parts of files from [python-docx](https://github.com/python-openxml/python-docx) ([MIT](office/LICENSE-python-docx.txt)), [python-pptx](https://github.com/scanny/python-pptx) ([MIT](office/LICENSE-python-pptx.txt)) and [ClosedXML](https://github.com/ClosedXML/ClosedXML) ([MIT](office/LICENSE-ClosedXML.txt)) |
| `musicxml/` | [MusicXML](https://github.com/w3c/musicxml), W3C Community Contributor License Agreement, as the schema says                              | [musicxmlTestSuite](https://github.com/cuthbertLab/musicxmlTestSuite) ([MIT](musicxml/LICENSE-musicxmlTestSuite.txt))                                                                                                                                                                                                |
| `wsdl/`     | [WSDL 1.1](http://schemas.xmlsoap.org/wsdl/), terms in the file                                                                           | [Apache CXF](https://github.com/apache/cxf), Apache License 2.0, as the file says                                                                                                                                                                                                                                    |
| `soap/`     | [SOAP 1.1](http://schemas.xmlsoap.org/soap/envelope/) and [1.2](http://www.w3.org/2003/05/soap-envelope/), W3C Software License           |                                                                                                                                                                                                                                                                                                                      |
| `xhtml/`    | [XHTML 1.0 Strict](https://www.w3.org/2002/08/xhtml/xhtml1-strict.xsd), W3C                                                               |                                                                                                                                                                                                                                                                                                                      |

The files are unchanged, apart from their names. `ubl/ubl.xsd` was written for
the tests: it imports the three kinds of documents that they read.

- `xhtml/` has no test yet: its types are rejected by xml-docs until
  [issue 37](https://github.com/jjwtay/xmlez/issues/37) is fixed.
- `musicxml/invalid/` holds documents that do not follow the schema. The parser
  must reject them, and say where.
- A test lists the elements whose children are written back in another order,
  and the namespaces of extensions that a schema does not have.

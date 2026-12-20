# KML files

KML 2.2 documents written by other people and programs, used by
`tests/kml-files.test.ts`: each one is read with the parser generated from the
OGC KML 2.2 schema and written back, and the result must say the same thing
as the original.

To add a file, put it here. It must be in the `http://www.opengis.net/kml/2.2`
namespace and use only what the schema declares: Google's `gx:` extensions
are not in the OGC schema.

| Files         | From                                                                                 | License                                     |
| ------------- | ------------------------------------------------------------------------------------ | ------------------------------------------- |
| `libkml-*`    | [libkml](https://github.com/libkml/libkml/tree/master/testdata/kml), `testdata/kml`  | BSD 3-Clause, [text](LICENSE-libkml.txt)    |
| `togeojson-*` | [togeojson](https://github.com/placemark/togeojson/tree/main/test/data), `test/data` | BSD 2-Clause, [text](LICENSE-togeojson.txt) |

The files are unchanged, apart from the prefix in their names.

`invalid/` holds documents from the same places that do not follow the
schema. The parser must reject them, and say where:

- `libkml-all-arrays.kml` has an empty `<maxSnippetLines/>`, which is an integer;
- `togeojson-twopoints.kml` has two features in `<kml>`, which takes one.

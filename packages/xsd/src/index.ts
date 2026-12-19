export type * from "./model.js";
export type {
  GeneratedSchema,
  GenerateXsdOptions,
  GenerateXsdResult,
  LoadSchemaSetOptions,
  SchemaComponent,
  SchemaDiagnostic,
  SchemaDocument,
  SchemaSet,
  Xsd11Feature,
} from "./types.js";
export { buildSchema, parseSchema } from "./generated/schema.xml.js";
export { findXsd11Features } from "./internal/features.js";
export { XML_NAMESPACE, XSD_NAMESPACE } from "./internal/namespace.js";
export { clarkName, loadSchemaSet, splitClarkName } from "./internal/resolve.js";
export { generateXsd, generateXsdFromFiles } from "./internal/write.js";
export {
  jsonRestriction,
  readJsonTags,
  type JsonRestriction,
  type JsonTags,
} from "./internal/json-schema.js";
export {
  formatAttributes,
  formatContent,
  parseAttributes,
  parseContent,
  quote,
  type ContentParticle,
  type Occurs,
} from "./internal/annotations.js";

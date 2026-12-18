export type * from "./model.js";
export type { Xsd11Feature } from "./types.js";
export { buildSchema, parseSchema } from "./generated/schema.xml.js";
export { findXsd11Features } from "./internal/features.js";
export { XSD_NAMESPACE } from "./internal/namespace.js";

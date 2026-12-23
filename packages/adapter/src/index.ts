/**
 * Public API entry point for @xmlez/adapter. Re-exports only.
 */
export type {
  XmlAdapter,
  XmlAttributes,
  XmlDocument,
  XmlElement,
  XmlNames,
  XmlNode,
  XmlReadOptions,
  XmlReadReport,
  XmlReadReportReason,
  XmlReplacement,
  XmlText,
  XmlWriteOptions,
} from "./types.js";
export {
  ATTRIBUTES_KEY,
  ATTRIBUTE_PREFIX,
  TEXT_KEY,
  createElement,
  createText,
  getAttributes,
  getChildren,
  getTagName,
  isXmlText,
} from "./internal/nodes.js";
export { escapeXmlAttribute, escapeXmlText, serializeXml } from "./internal/serialize.js";
export { replaceElements } from "./internal/replace.js";
export { XmlDataError, XmlParseError } from "./internal/errors.js";
export {
  conformanceCases,
  type ConformanceCase,
  type ParseConformanceCase,
  type RejectConformanceCase,
  type RoundtripConformanceCase,
} from "./internal/conformance.js";

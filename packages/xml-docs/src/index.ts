/**
 * Public API entry point for @xmlez/xml-docs. Re-exports only.
 */
export {
  extractModel,
  extractModelFromFiles,
  generate,
  generateFromProgram,
} from "./internal/generate.js";
export { runCli, type CliIo } from "./internal/cli.js";
export type {
  AliasModel,
  Annotation,
  AnyAttributeField,
  AnyField,
  AttributeField,
  ChoiceField,
  ChoiceMember,
  ChoiceMemberType,
  DocumentModel,
  ElementField,
  FieldModel,
  KindField,
  ListField,
  Namespace,
  NilField,
  NilMember,
  ScalarType,
  TextField,
  TypedField,
  TypedMember,
  TypeModel,
  TypeNameField,
  ValueType,
} from "./internal/model.js";
export type {
  EmitOptions,
  ExtractModelOptions,
  ExtractModelResult,
  GenerateFromProgramOptions,
  GenerateOptions,
  GenerateResult,
  ProgramOptions,
  XmlDocsDiagnostic,
} from "./types.js";

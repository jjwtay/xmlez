/**
 * Public API entry point for @xmlez/xml-docs. Re-exports only.
 */
export { generate, generateFromProgram } from "./internal/generate.js";
export { runCli, type CliIo } from "./internal/cli.js";
export type {
  EmitOptions,
  GenerateFromProgramOptions,
  GenerateOptions,
  GenerateResult,
  XmlDocsDiagnostic,
} from "./types.js";

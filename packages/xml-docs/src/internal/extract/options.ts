/** The options and result of an extraction. */

import type { XmlDocsDiagnostic } from "../../types.js";
import type { DocumentModel } from "../model.js";

export interface ExtractOptions {
  /** Describe every exported type and scalar alias of the files, not only `@xmlRoot` types and what they use. */
  readonly all?: boolean;
}

export interface ExtractResult {
  readonly model: DocumentModel;
  readonly diagnostics: readonly XmlDocsDiagnostic[];
}

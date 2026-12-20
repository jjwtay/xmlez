/** A schema document while it is being written. */

import type { SchemaContent } from "../../model.js";

/** A schema document being written. */
export interface DocumentBuilder {
  location: string;
  readonly namespace: string | undefined;
  readonly attributes: Map<string, string>;
  readonly imports: { namespace: string; location: string | undefined }[];
  readonly appinfo: string[];
  doc: string | undefined;
  readonly content: SchemaContent[];
  /** Namespaces whose prefixes the document uses. */
  readonly used: Set<string>;
  /** Whether an `@xsdSchema` holder describes it. */
  explicit: boolean;
}

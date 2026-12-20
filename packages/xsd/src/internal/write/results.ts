/** Turns the documents that were written to into schemas and XML text. */

import type { XmlAdapter } from "@xmlez/adapter";
import { buildSchema } from "../../generated/schema.xml.js";
import type { Import, Schema } from "../../model.js";
import type { GeneratedSchema } from "../../types.js";
import { XML_NAMESPACE, XSD_NAMESPACE } from "../namespace.js";
import { annotationOf } from "./annotation.js";
import { indent } from "./format.js";
import type { WriterState } from "./state.js";

/** The documents that were written to, serialized. */
export function results(state: WriterState, adapter: XmlAdapter): GeneratedSchema[] {
  const builders = [...state.documents.values()].filter(
    (builder) => builder.explicit || builder.content.length > 0,
  );
  return builders.map((builder) => {
    if (!builder.explicit) {
      for (const namespace of builder.used) {
        const other = state.documents.get(namespace);
        if (namespace !== builder.namespace && namespace !== XSD_NAMESPACE && other !== undefined) {
          builder.imports.push({ namespace, location: other.location });
        }
      }
    }
    const declarations: Record<string, string> = {};
    for (const namespace of builder.used) {
      if (namespace !== XSD_NAMESPACE && namespace !== XML_NAMESPACE) {
        declarations[`xmlns:${state.prefixOf.get(namespace) ?? ""}`] = namespace;
      }
    }
    const imports: Import[] = builder.imports.map((entry) => ({
      kind: "import",
      namespace: entry.namespace,
      ...(entry.location === undefined ? {} : { schemaLocation: entry.location }),
    }));
    const annotation = annotationOf(builder.doc, builder.appinfo);
    const attributes = Object.fromEntries(builder.attributes);
    const schema: Schema = {
      kind: "schema",
      ...(builder.namespace === undefined ? {} : { targetNamespace: builder.namespace }),
      ...attributes,
      ...(Object.keys(declarations).length === 0 ? {} : { otherAttributes: declarations }),
      content: [...(annotation === undefined ? [] : [annotation]), ...imports, ...builder.content],
    };
    return {
      location: builder.location,
      targetNamespace: builder.namespace,
      schema,
      xml: `<?xml version="1.0" encoding="UTF-8"?>\n${indent(buildSchema(schema, adapter), adapter)}\n`,
    };
  });
}

/** What every field model has besides its kind. */

import type { ChoiceField } from "../model.js";

/** What every field model has besides its kind. */
export type FieldCommon = Pick<
  ChoiceField,
  "property" | "optional" | "declaredBy" | "alias" | "doc" | "annotations"
>;

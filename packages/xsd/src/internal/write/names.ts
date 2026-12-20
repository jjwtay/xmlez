/** Qualified names in annotations. */

export const XSD_PREFIX = "xs";

export interface QName {
  readonly namespace: string | undefined;
  readonly local: string;
}

/** Identifies an attribute group. */
export function groupKey(name: QName): string {
  return `${name.namespace ?? ""} ${name.local}`;
}

/** Leaves out text without moving what follows it. */

/** `text` as spaces, keeping line breaks so that reported positions do not move. */
export function blank(text: string): string {
  return text.replaceAll(/[^\n]/g, " ");
}

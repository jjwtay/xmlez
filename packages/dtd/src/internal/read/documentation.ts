/** Makes documentation of a comment. */

/** The text of a comment, without the lines and ends that only decorate it. */
export function documentation(comment: string): string {
  return comment
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/^[=*~.#-]{3,}\s*/, "")
        .replace(/(?<![=*~.#-])[=*~.#-]{3,}$/, "")
        .trim(),
    )
    .join("\n")
    .trim();
}

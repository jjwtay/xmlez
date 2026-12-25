/** The error for a DTD that cannot be read. */

/** What cannot be read in a DTD, and where. The message ends with the position. */
export class DtdError extends Error {
  override readonly name = "DtdError";
  /** The file or URL. */
  readonly location: string;
  /** The line, from 1. In a parameter entity, that of the reference to it. */
  readonly line: number;
  /** The column, from 1. */
  readonly column: number;

  constructor(message: string, location: string, line: number, column: number) {
    super(`${message} (${location}, line ${line}, column ${column})`);
    this.location = location;
    this.line = line;
    this.column = column;
  }
}

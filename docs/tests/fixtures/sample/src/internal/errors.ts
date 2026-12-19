/** Thrown when greeting fails. */
export class SampleError extends Error {
  /** The name that could not be greeted. */
  readonly who: string;

  constructor(who: string) {
    super(`Cannot greet ${who}`);
    this.who = who;
  }
}

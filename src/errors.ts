/** A wrong command line. The CLI prints the message and exits with code 2. */
export class UsageError extends Error {
  override name = "UsageError";
}

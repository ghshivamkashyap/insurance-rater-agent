/** An error whose message is safe and useful to show to the person who uploaded the PDF. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

/** Message stored on a failed run: user-facing errors verbatim, anything else generic (details go to the server log). */
export function describeFailure(err: unknown): string {
  if (err instanceof UserFacingError) return err.message;
  return 'Analysis failed because of an internal error. Use "Re-run" to try again.';
}

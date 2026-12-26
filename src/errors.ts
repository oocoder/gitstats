/** A failure the CLI expects and states in one plain line, with its exit code. */
export class CliError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode = 1) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
  }
}

/** Exit code for a command line the tool could not act on. */
export const EXIT_USAGE = 2;
export const EXIT_FAILURE = 1;

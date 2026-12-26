/** gitstats: sync GitHub history by default, or scan local repos with --local. */
import { dirname, fromFileUrl, resolve } from "jsr:@std/path@^1";
import { tmpdir } from "node:os";
import { collect } from "./collect.ts";
import {
  authorEmails,
  type Authors,
  DEFAULT_AUTHORS_FILE,
  expandHome,
  findRepos,
  resolveAuthors,
} from "./git.ts";
import { CliError, EXIT_FAILURE, EXIT_USAGE } from "./errors.ts";
export { EXIT_USAGE } from "./errors.ts";
import { summarize } from "./summarize.ts";
import { renderHtml } from "./render.ts";
import { createGitHubFetcher, type Fetcher, resolveLogin, resolveToken } from "./github.ts";
import { syncRemote } from "./sync.ts";
import type { CommitRow, Summary, Totals } from "./types.ts";
import type { RemoteChrome } from "./render.ts";
import type { SyncReceipt } from "./sync.ts";

export const VERSION = "0.5.0";

function shortCommit(): string {
  try {
    let gitDir = resolve(dirname(fromFileUrl(import.meta.url)), "..", ".git");
    try {
      if (Deno.statSync(gitDir).isFile) {
        gitDir = Deno.readTextFileSync(gitDir).trim().replace(/^gitdir:\s*/, "");
      }
    } catch {
      return "";
    }
    let head = Deno.readTextFileSync(`${gitDir}/HEAD`).trim();
    if (head.startsWith("ref: ")) {
      head = Deno.readTextFileSync(`${gitDir}/${head.slice(5).trim()}`).trim();
    }
    return /^[0-9a-f]{9,40}$/.test(head) ? head.slice(0, 9) : "";
  } catch {
    return "";
  }
}
const COMMIT = shortCommit();
export const VERSION_TAG = COMMIT ? ` (${COMMIT})` : "";
const DEFAULT_DIR = `${Deno.env.get("HOME") ?? ""}/projects`;
const DEFAULT_DASHBOARD = `${tmpdir()}/gitstats/ai-contribution.html`;
const REMOTE_CACHE = `${tmpdir()}/gitstats/github-sync.json`;

export type CliArgs =
  | { mode: "remote" }
  | { mode: "local"; dir: string }
  | { mode: "help" }
  | { mode: "version" };

const LONG_FLAGS = ["--local", "--help", "--version"];

/** Levenshtein distance, for "did you mean". */
function edits(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/** The real flag an unknown long flag is closest to, within two edits. */
export function suggestionFor(flag: string): string | undefined {
  if (!flag.startsWith("--")) return undefined;
  let best: string | undefined;
  let distance = 3;
  for (const known of LONG_FLAGS) {
    const d = edits(flag, known);
    if (d < distance) {
      distance = d;
      best = known;
    }
  }
  return best;
}

/** `-h` or `--help`, and `--version`, `-V` or `-v`, win wherever they appear. */
export function parseCli(argv: readonly string[]): CliArgs | { error: string } {
  let local = false;
  let dir: string | undefined;
  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") return { mode: "help" };
    if (arg === "--version" || arg === "-V" || arg === "-v") return { mode: "version" };
  }
  for (const arg of argv) {
    if (arg === "--local" || arg.startsWith("--local=")) {
      if (local) return { error: "--local was given more than once." };
      local = true;
      if (arg.length > "--local".length) {
        const value = arg.slice("--local=".length);
        if (!value) return { error: "--local= needs a directory. Use --local DIR or --local=DIR." };
        dir = value;
      }
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") {
      const guess = suggestionFor(arg);
      return {
        error: `Unknown option: ${arg}.${guess ? ` Did you mean ${guess}?` : ""}`,
      };
    }
    if (!local) return { error: `Pass --local before a directory: gitstats --local ${arg}` };
    if (dir !== undefined) return { error: `Unexpected argument: ${arg}` };
    dir = arg;
  }
  if (local) return { mode: "local", dir: expandHome(dir ?? DEFAULT_DIR) };
  return { mode: "remote" };
}

export const HELP = `gitstats ${VERSION}${VERSION_TAG}

A one-file dashboard of how much of your work flows through AI agents.

Usage:
  gitstats                 sync GitHub and open the dashboard
  gitstats --local [DIR]   scan local repos and open the dashboard

Example:
  gitstats --local ~/work   scan the git repos under ~/work

Options:
  --local[=DIR]   scan local repos instead of GitHub, under DIR (default ~/projects)
  -h, --help      show this help
  -V, --version   show the version (also -v)

GitHub mode reads all repositories you can access and counts commits on their
default branches. Sign in with gh or set GITHUB_TOKEN. The first sync takes a
few minutes. Later runs use an incremental cache and take seconds. GitHub mode
needs plain email addresses in ~/.config/gitstats/authors.txt.

Local mode scans git repos under DIR, three levels deep, and keeps all
branches and filtered line counts. The dashboard lands in
${DEFAULT_DASHBOARD}; the cache is kept under the OS temp directory.

A commit counts when its author email matches ~/.config/gitstats/authors.txt
(GITSTATS_AUTHORS overrides the path). Without that file, the address in your
git config counts alone, and the run says so. A commit's Co-Authored-By:
<harness> (<model>) trailer names the harness and model. The tool reports
what the trailers say and never guesses; a commit with no trailer stays
Unattributed. Nothing is uploaded.

Exit codes:
  0  success: the dashboard was written
  1  failure: nothing was written, or the data is incomplete with nothing to show
  2  usage: the command line was not understood, or the authors file is unusable

Docs and issues: https://github.com/oocoder/gitstats/issues`;

export interface CliIo {
  /** stdout: only the `wrote <path>` line, and help and version. */
  out: (text: string) => void;
  /** A progress line, on stderr. */
  progress?: (text: string) => void;
  /** A line redrawn in place on stderr, for a terminal. */
  live?: (text: string) => void;
  /** Finish the redrawn line, so the next line starts at column zero. */
  liveEnd?: () => void;
  err: (text: string) => void;
  open?: (file: string) => void;
  dashboardFile?: string;
  authors?: () => Promise<Authors>;
  fetcher?: Fetcher;
  token?: () => Promise<string>;
  login?: () => Promise<string>;
  remoteCache?: string;
}
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
export const stdIo: CliIo = {
  out: (text) => console.log(text),
  progress: (text) => console.error(text),
  err: (text) => console.error(text),
  // The animated line is for a person watching a terminal; a pipe or a file
  // gets the start and finish lines only.
  live: (text) => {
    if (Deno.stderr.isTerminal()) Deno.stderr.writeSync(encode(`\r${text}`));
  },
  liveEnd: () => {
    if (Deno.stderr.isTerminal()) Deno.stderr.writeSync(encode("\n"));
  },
  open: (file) => {
    // Opening a browser makes sense only for a person at a terminal.
    if (!Deno.stdout.isTerminal()) return;
    const result = new Deno.Command("open", { args: [file], stdout: "null", stderr: "null" })
      .outputSync();
    if (!result.success) throw new Error("open failed");
  },
};

/** `Incomplete: 3 of 58 repos could not be read (a/b, c/d, e/f). ...` */
export function incompleteLine(
  failed: readonly string[],
  total: number,
  lastError: string | undefined,
): string {
  const shown = failed.slice(0, 3);
  const rest = failed.length - shown.length;
  const names = rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
  let line =
    `Incomplete: ${failed.length} of ${total} repos could not be read (${names}). Totals may be low.`;
  if (lastError) line += ` Last error: ${lastError.replace(/\.+$/, "")}.`;
  return `${line} Run gitstats again to retry.`;
}

function compileAuthors(lines: readonly string[], path: string): RegExp {
  const pattern = lines.join("|");
  try {
    return new RegExp(pattern, "i");
  } catch (error) {
    throw new CliError(
      `Your author patterns could not be used as a regular expression (${
        error instanceof Error ? error.message : "invalid pattern"
      }). Check ${path}. Nothing was run.`,
    );
  }
}

interface Outcome {
  rows: CommitRow[];
  per: Record<string, Summary>;
  failed: string[];
  lastError?: string;
  reposSeen: number;
  /** Present in GitHub mode: it switches on the remote page notes. */
  chrome?: RemoteChrome;
  receipt?: SyncReceipt;
}

export async function run(argv: readonly string[], io: CliIo): Promise<number> {
  const parsed = parseCli(argv);
  if ("error" in parsed) {
    io.err(`${parsed.error} Nothing was run. See: gitstats --help.`);
    return EXIT_USAGE;
  }
  if (parsed.mode === "help") {
    io.out(HELP);
    return 0;
  }
  if (parsed.mode === "version") {
    io.out(`gitstats ${VERSION}${VERSION_TAG}`);
    return 0;
  }
  const progress = io.progress ?? io.err;
  const output = io.dashboardFile ?? DEFAULT_DASHBOARD;
  let liveOpen = false;
  const live = (text: string): void => {
    io.live?.(text);
    liveOpen = true;
  };
  const endLive = (): void => {
    if (liveOpen) io.liveEnd?.();
    liveOpen = false;
  };
  try {
    const authors = await (io.authors ? io.authors() : resolveAuthors());
    if (authors.fallback) {
      const reason = authors.fallback.reason === "missing"
        ? "No authors file found."
        : "Your authors file is empty.";
      io.err(
        `${reason} Counting commits by ${authors.fallback.email} from git config. Add other addresses to ${DEFAULT_AUTHORS_FILE}.`,
      );
    }
    const authorRe = compileAuthors(authors.lines, authors.path);
    const outcome: Outcome = parsed.mode === "local"
      ? await runLocal(parsed.dir, authorRe, progress)
      : await runRemote(io, authorRe, authors, progress, live);
    endLive();
    const { rows, per, failed, lastError, reposSeen, chrome, receipt } = outcome;
    if (failed.length > 0) io.err(incompleteLine(failed, reposSeen, lastError));
    if (rows.length === 0 && failed.length > 0) {
      // Nothing trustworthy to show: leave any earlier dashboard in place.
      return EXIT_FAILURE;
    }
    const total: Totals = { ...summarize(rows), repos: Object.keys(per).length };
    await Deno.mkdir(dirname(output), { recursive: true });
    await Deno.writeTextFile(
      output,
      renderHtml(total, per, chrome),
    );
    if (rows.length === 0 && reposSeen > 0) {
      io.err(`No commits matched your author emails. Check ${authors.path}.`);
    }
    if (receipt) {
      progress(
        receipt.cached === 0
          ? `Done. Found ${rows.length} commits across ${receipt.checked} repos. Your dashboard is ready.`
          : `Done. Added ${receipt.added} new commits. Your dashboard is updated.`,
      );
    }
    io.out(`wrote ${output}`);
  } catch (error) {
    endLive();
    if (error instanceof CliError) {
      io.err(error.message);
      return error.exitCode;
    }
    const message = error instanceof Error ? error.message : String(error);
    io.err(
      `Something went wrong: ${message}. Please report it: https://github.com/oocoder/gitstats/issues`,
    );
    return EXIT_FAILURE;
  }
  try {
    io.open?.(output);
  } catch {
    // Opening a browser is a courtesy; the file is written either way.
    io.err("Could not open it for you. Open the file above in a browser.");
  }
  return 0;
}

async function runLocal(
  dir: string,
  authorRe: RegExp,
  progress: (text: string) => void,
): Promise<Outcome> {
  const home = Deno.env.get("HOME") ?? "";
  const absDir = resolve(dir);
  const scope = home && absDir.startsWith(`${home}/`) ? `~${absDir.slice(home.length)}` : absDir;
  const stat = await Deno.stat(dir).catch(() => null);
  if (stat === null) {
    throw new CliError(`There is no directory at ${dir}. Nothing was run.`, EXIT_USAGE);
  }
  if (!stat.isDirectory) {
    throw new CliError(`${dir} is not a directory. Nothing was run.`, EXIT_USAGE);
  }
  const repos = findRepos(dir);
  if (repos.length === 0) {
    throw new CliError(
      `No git repos found under ${scope} (searched 3 levels down). Nothing was written.`,
    );
  }
  const found = `Found ${repos.length} ${repos.length === 1 ? "repo" : "repos"} under ${scope}.`;
  progress(`${found} Reading your commit history.`);
  const collection = collect(repos, authorRe, progress);
  return { ...collection, reposSeen: repos.length }; // no chrome: a local page
}

export async function runRemote(
  io: CliIo,
  authorRe: RegExp,
  authors: Authors,
  progress: (text: string) => void,
  live: (text: string) => void,
): Promise<Outcome> {
  progress("First sync takes a few minutes. Later syncs take seconds.");
  const emails = await authorEmails(authors);
  const token = io.fetcher ? "injected" : await (io.token ? io.token() : resolveToken());
  const fetcher = io.fetcher ?? createGitHubFetcher(token);
  const login = await (io.login ? io.login() : resolveLogin(fetcher));
  const remote = await syncRemote(
    fetcher,
    io.remoteCache ?? REMOTE_CACHE,
    login,
    emails,
    authorRe,
    (checked, added) =>
      live(`Syncing from GitHub... ${checked} repos checked, ${added} new commits found.`),
  );
  return {
    ...remote,
    reposSeen: remote.repos.length,
    chrome: { shortfall: remote.receipt.shortfall },
  };
}

if (import.meta.main) Deno.exit(await run(Deno.args, stdIo));

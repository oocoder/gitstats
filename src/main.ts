/** gitstats: sync GitHub history by default, or scan local repos with --local. */
import { dirname, fromFileUrl, resolve } from "jsr:@std/path@^1";
import { DEFAULT_AUTHORS_FILE } from "./git.ts";
import { tmpdir } from "node:os";
import { collect } from "./collect.ts";
import { authorEmails, type Authors, findRepos, resolveAuthors } from "./git.ts";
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

export function parseCli(argv: readonly string[]): CliArgs | { error: string } {
  if (argv.length === 0) return { mode: "remote" };
  if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) return { mode: "help" };
  if (argv.length === 1 && ["--version", "-V"].includes(argv[0])) return { mode: "version" };
  if (argv[0] === "--local") {
    if (argv.length > 2) return { error: `Unexpected argument: ${argv[2]}` };
    if (argv[1]?.startsWith("-")) return { error: `Unknown option: ${argv[1]}` };
    return { mode: "local", dir: argv[1] ?? DEFAULT_DIR };
  }
  if (argv[0].startsWith("-")) return { error: `Unknown option: ${argv[0]}` };
  return { error: `Pass --local before a directory: gitstats --local ${argv[0]}` };
}

export const HELP = `gitstats ${VERSION}${VERSION_TAG}

A one-file dashboard of how much of your work flows through AI agents.

Usage:
  gitstats                 sync GitHub and open the dashboard
  gitstats --local [DIR]   scan local repos and open the dashboard
  gitstats --help
  gitstats --version

GitHub mode reads all repositories you can access and counts commits on their
default branches. Sign in with gh or set GITHUB_TOKEN. The first sync takes a
few minutes. Later runs use an incremental cache and take seconds. GitHub mode
needs plain email addresses in ~/.config/gitstats/authors.txt.

Local mode scans git repos under DIR (default ~/projects, depth 3). It keeps
the local scan behavior, including all branches and filtered line counts.
The dashboard lands in ${DEFAULT_DASHBOARD}; the cache is kept under the OS temp directory.

A commit counts when its author email matches ~/.config/gitstats/authors.txt
(GITSTATS_AUTHORS overrides the path). Its Co-Authored-By: <harness>
(<model>) trailer names the harness and model. The utility reports what the
trailers say and never guesses; a commit with no line stays Unattributed.
GitHub mode reads from GitHub; it does
not upload anything.

  -h, --help        show this help
  -V, --version     show version`;

export interface CliIo {
  out: (text: string) => void;
  progress?: (text: string) => void;
  liveProgress?: (text: string) => void;
  err: (text: string) => void;
  open?: (file: string) => void;
  dashboardFile?: string;
  authors?: () => Promise<Authors>;
  fetcher?: Fetcher;
  token?: () => Promise<string>;
  login?: () => Promise<string>;
  remoteCache?: string;
}
export const stdIo: CliIo = {
  out: (text) => console.log(text),
  err: (text) => console.error(text),
  liveProgress: (text) => Deno.stdout.writeSync(new TextEncoder().encode(`\r${text}`)),
  open: (file) => {
    new Deno.Command("open", { args: [file], stdout: "null", stderr: "null" }).outputSync();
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
    io.err(`CLI_USAGE ${parsed.error}. Nothing was run. See: gitstats --help`);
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
  const progress = io.progress ?? io.out;
  const output = io.dashboardFile ?? DEFAULT_DASHBOARD;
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
      : await runRemote(io, authorRe, authors, progress);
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
  } catch { /* Opening the generated file is best effort. */ }
  return 0;
}

async function runLocal(
  dir: string,
  authorRe: RegExp,
  progress: (text: string) => void,
): Promise<Outcome> {
  try {
    if (!(await Deno.stat(dir)).isDirectory) throw new Error("not a directory");
  } catch {
    throw new CliError(
      `no such directory: ${dir}. Pass --local DIR to scan it. See: gitstats --help`,
      EXIT_USAGE,
    );
  }
  const home = Deno.env.get("HOME") ?? "";
  const absDir = resolve(dir);
  const scope = home && absDir.startsWith(`${home}/`) ? `~${absDir.slice(home.length)}` : absDir;
  const repos = findRepos(dir);
  const found = `Found ${repos.length} ${repos.length === 1 ? "repo" : "repos"} under ${scope}.`;
  progress(repos.length ? `${found} Reading your commit history.` : found);
  const collection = collect(repos, authorRe, progress);
  return { ...collection, reposSeen: repos.length }; // no chrome: a local page
}

async function runRemote(
  io: CliIo,
  authorRe: RegExp,
  authors: Authors,
  progress: (text: string) => void,
): Promise<Outcome> {
  progress("First sync takes a few minutes. Later syncs take seconds.");
  const emails = await authorEmails(authors);
  const token = io.fetcher ? "injected" : await (io.token ? io.token() : resolveToken());
  const fetcher = io.fetcher ?? createGitHubFetcher(token);
  const login = await (io.login ? io.login() : resolveLogin(fetcher));
  const live = io.liveProgress ?? progress;
  const remote = await syncRemote(
    fetcher,
    io.remoteCache ?? REMOTE_CACHE,
    login,
    emails,
    authorRe,
    (checked, added) =>
      live(`Syncing from GitHub... ${checked} repos checked, ${added} new commits found.`),
  );
  if (io.liveProgress) io.liveProgress("\n");
  return {
    ...remote,
    reposSeen: remote.repos.length,
    chrome: { shortfall: remote.receipt.shortfall },
  };
}

if (import.meta.main) Deno.exit(await run(Deno.args, stdIo));

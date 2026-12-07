/** gitstats: sync GitHub history by default, or scan local repos with --local. */
import { dirname, fromFileUrl, resolve } from "jsr:@std/path@^1";
import { tmpdir } from "node:os";
import { buildSessionIndex, INDEX_PATH, loadSessionIndex } from "./index.ts";
import { collect } from "./collect.ts";
import { authorEmails, defaultAuthorRegex, findRepos } from "./git.ts";
import { summarize } from "./summarize.ts";
import { renderHtml } from "./render.ts";
import { createGitHubFetcher, type Fetcher, resolveLogin, resolveToken } from "./github.ts";
import { syncRemote } from "./sync.ts";
import type { Totals } from "./types.ts";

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
export const EXIT_USAGE = 2;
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
(<model>) trailer names the harness and model. Missing labels are inferred from
Claude Code, Codex and pi session logs. GitHub mode reads from GitHub; it does
not upload anything.

  -h, --help        show this help
  -V, --version     show version`;

export interface CliIo {
  out: (text: string) => void;
  progress?: (text: string) => void;
  liveProgress?: (text: string) => void;
  err: (text: string) => void;
  open?: (file: string) => void;
  buildIndex?: () => void;
  dashboardFile?: string;
  authorRegex?: () => Promise<string>;
  authorEmails?: () => Promise<string[]>;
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
  buildIndex: () => buildSessionIndex(),
};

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
  const indexProgress = "I'm building the session log index. This can take a little while.";
  if (parsed.mode === "local") {
    try {
      if (!(await Deno.stat(parsed.dir)).isDirectory) throw new Error("not a directory");
    } catch {
      io.err(
        `CLI_USAGE no such directory: ${parsed.dir}. Pass --local DIR to scan it. See: gitstats --help`,
      );
      return EXIT_USAGE;
    }
    const home = Deno.env.get("HOME") ?? "";
    const absDir = resolve(parsed.dir);
    const scope = home && absDir.startsWith(`${home}/`) ? `~${absDir.slice(home.length)}` : absDir;
    progress(indexProgress);
    (io.buildIndex ?? (() => buildSessionIndex()))();
    const repos = findRepos(parsed.dir);
    const found = `Found ${repos.length} ${repos.length === 1 ? "repo" : "repos"} under ${scope}.`;
    progress(repos.length ? `${found} Reading your commit history.` : found);
    const { rows, per } = collect(
      repos,
      new RegExp(await (io.authorRegex ? io.authorRegex() : defaultAuthorRegex()), "i"),
      loadSessionIndex(INDEX_PATH),
      progress,
    );
    const total: Totals = { ...summarize(rows), repos: Object.keys(per).length };
    await Deno.mkdir(dirname(output), { recursive: true });
    await Deno.writeTextFile(output, renderHtml(total, per));
  } else {
    progress(indexProgress);
    (io.buildIndex ?? (() => buildSessionIndex()))();
    try {
      progress("First sync takes a few minutes. Later syncs take seconds.");
      const emails = await (io.authorEmails ? io.authorEmails() : authorEmails());
      const authorPattern = await (io.authorRegex ? io.authorRegex() : defaultAuthorRegex());
      const authorRe = new RegExp(authorPattern, "i");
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
        loadSessionIndex(INDEX_PATH),
        (checked, added) =>
          live(`Syncing from GitHub... ${checked} repos checked, ${added} new commits found.`),
      );
      const total: Totals = { ...summarize(remote.rows), repos: Object.keys(remote.per).length };
      await Deno.mkdir(dirname(output), { recursive: true });
      await Deno.writeTextFile(output, renderHtml(total, remote.per, remote.receipt));
      if (io.liveProgress) io.liveProgress("\n");
      io.out(
        remote.receipt.cached === 0
          ? `Done. Found ${remote.rows.length} commits across ${remote.receipt.checked} repos. Your dashboard is ready.`
          : `Done. Added ${remote.receipt.added} new commits. Your dashboard is updated.`,
      );
    } catch (error) {
      io.err(error instanceof Error ? error.message : "GitHub sync failed.");
      return 1;
    }
  }
  io.out(`wrote ${output}`);
  try {
    io.open?.(output);
  } catch { /* Opening the generated file is best effort. */ }
  return 0;
}

if (import.meta.main) Deno.exit(await run(Deno.args, stdIo));

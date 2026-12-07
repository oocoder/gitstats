/** gitstats: one command — scan git repos, write the AI-contribution dashboard, open it. */
import { basename, dirname, fromFileUrl, resolve } from "jsr:@std/path@^1";
import { tmpdir } from "node:os";
import { buildSessionIndex, INDEX_PATH, loadSessionIndex } from "./index.ts";
import { defaultAuthorRegex, findRepos, repoCommits } from "./git.ts";
import { summarize } from "./summarize.ts";
import { renderHtml } from "./render.ts";
import type { CommitRow, Summary, Totals } from "./types.ts";

export const VERSION = "0.4.0";

/** Short hash of the checkout the script runs from, so a version report names
 * the exact build. Reads .git directly, no git binary needed. Empty when the
 * source is not a checkout, so nothing here can fail a run. */
function shortCommit(): string {
  try {
    let gitDir = resolve(dirname(fromFileUrl(import.meta.url)), "..", ".git");
    try {
      if (Deno.statSync(gitDir).isFile) {
        // Worktree: .git is a file pointing at the real git dir.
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
/** Usage errors exit 2; runtime failures exit 1. */
export const EXIT_USAGE = 2;
const DEFAULT_DIR = `${Deno.env.get("HOME") ?? ""}/projects`;
const DEFAULT_DASHBOARD = `${tmpdir()}/gitstats/ai-contribution.html`;

export interface CliArgs {
  dir: string;
  help: boolean;
  version: boolean;
}

export function parseCli(argv: readonly string[]): CliArgs | { error: string } {
  const [first, ...extra] = argv;
  const dir = first !== undefined && !first.startsWith("-") ? first : undefined;
  if (dir && extra.length > 0) return { error: `Unexpected argument: ${extra[0]}` };
  const flags = dir === undefined ? argv : extra;
  for (const flag of flags) {
    if (flag === "--help" || flag === "-h") {
      return { dir: dir ?? DEFAULT_DIR, help: true, version: false };
    }
    if (flag === "--version" || flag === "-V") {
      return { dir: dir ?? DEFAULT_DIR, help: false, version: true };
    }
    return { error: `Unknown option: ${flag}` };
  }
  return { dir: dir ?? DEFAULT_DIR, help: false, version: false };
}

export const HELP = `gitstats ${VERSION}${VERSION_TAG}

gitstats scans your git history and draws a one-file dashboard of
AI-assisted work.

Usage:
  gitstats [DIR]        generate the AI-contribution dashboard and open it

DIR defaults to ~/projects; every git repo under it (depth 3) is scanned.
The dashboard lands in ${DEFAULT_DASHBOARD} (ephemeral: the OS purges tmp).

How it counts
  A commit counts when its author email matches ~/.config/gitstats/authors.txt
  (GITSTATS_AUTHORS overrides the path). Its Co-Authored-By: <harness>
  (<model>) trailer line names the harness and the model. Missing labels are
  inferred from Claude Code, Codex and pi session logs. Nothing is uploaded.

  -h, --help        show this help
  -V, --version     show version`;

export interface CliIo {
  out: (text: string) => void;
  progress?: (text: string) => void;
  err: (text: string) => void;
  open?: (file: string) => void;
  buildIndex?: () => void;
  dashboardFile?: string;
  authorRegex?: () => Promise<string>;
}
export const stdIo: CliIo = {
  out: (text) => console.log(text),
  err: (text) => console.error(text),
  open: (file) => {
    new Deno.Command("open", { args: [file], stdout: "null", stderr: "null" }).outputSync();
  },
  buildIndex: () => buildSessionIndex(),
};

/** Scan repos, dedupe commits by SHA across clones, and summarize. */
function scanRepos(
  repos: string[],
  authorRe: RegExp,
  progress: (text: string) => void,
): { rows: CommitRow[]; per: Record<string, Summary> } {
  const index = loadSessionIndex(INDEX_PATH);
  const rows: CommitRow[] = [];
  const per: Record<string, Summary> = {};
  const seen = new Set<string>();
  for (const [repoIndex, repo] of repos.entries()) {
    progress(`Reading ${basename(resolve(repo))} (${repoIndex + 1}/${repos.length}).`);
    const fresh = repoCommits(repo, authorRe, undefined, index).filter((row) => !seen.has(row.sha));
    for (const row of fresh) seen.add(row.sha);
    if (fresh.length) {
      per[basename(resolve(repo))] = summarize(fresh);
      rows.push(...fresh);
    }
  }
  return { rows, per };
}

export async function run(argv: readonly string[], io: CliIo): Promise<number> {
  const parsed = parseCli(argv);
  if ("error" in parsed) {
    io.err(`CLI_USAGE ${parsed.error}. Nothing was run. See: gitstats --help`);
    return EXIT_USAGE;
  }
  if (parsed.help) {
    io.out(HELP);
    return 0;
  }
  if (parsed.version) {
    io.out(`gitstats ${VERSION}${VERSION_TAG}`);
    return 0;
  }
  // Validate before any work: a missing scan dir otherwise silently writes an empty dashboard.
  try {
    if (!(await Deno.stat(parsed.dir)).isDirectory) throw new Error("not a directory");
  } catch {
    io.err(
      `CLI_USAGE no such directory: ${parsed.dir}. Pass the folder that holds your git repos: gitstats DIR. See: gitstats --help`,
    );
    return EXIT_USAGE;
  }
  const progress = io.progress ?? io.out;
  const home = Deno.env.get("HOME") ?? "";
  const absDir = resolve(parsed.dir);
  const scope = home && absDir.startsWith(`${home}/`) ? `~${absDir.slice(home.length)}` : absDir;
  progress("I'm building the session log index. This can take a little while.");
  (io.buildIndex ?? (() => buildSessionIndex()))();
  const output = io.dashboardFile ?? DEFAULT_DASHBOARD;
  const repos = findRepos(parsed.dir);
  const found = `Found ${repos.length} ${repos.length === 1 ? "repo" : "repos"} under ${scope}.`;
  progress(repos.length ? `${found} Reading your commit history.` : found);
  const { rows, per } = scanRepos(
    repos,
    new RegExp(
      await (io.authorRegex ? io.authorRegex() : defaultAuthorRegex()),
      "i",
    ),
    progress,
  );
  const total: Totals = { ...summarize(rows), repos: Object.keys(per).length };
  await Deno.mkdir(dirname(output), { recursive: true });
  await Deno.writeTextFile(output, renderHtml(total, per));
  io.out(`wrote ${output}`);
  try {
    io.open?.(output);
  } catch { /* Opening the generated file is best effort. */ }
  return 0;
}

if (import.meta.main) Deno.exit(await run(Deno.args, stdIo));

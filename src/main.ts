/**
 * git ai-stats: share of your commits co-authored by AI, by harness / model /
 * family. Counts non-merge commits on all branches whose author email matches
 * --author, reads `Co-Authored-By: <harness> (<model>) <address>` trailer
 * lines, and infers missing/unknown labels from the session-log index.
 */
import { parseArgs } from "jsr:@std/cli@^1";
import { basename, resolve } from "jsr:@std/path@^1";
import { buildSessionIndex, INDEX_PATH, loadSessionIndex } from "./index.ts";
import { defaultAuthorRegex, findRepos, repoCommits } from "./git.ts";
import { summarize } from "./summarize.ts";
import { renderTextReport } from "./report.ts";
import { renderHtml } from "./render.ts";
import type { CommitRow, Summary, Totals } from "./types.ts";

export const VERSION = "2.0.0";
/** Usage errors exit 2; runtime failures exit 1. */
export const EXIT_USAGE = 2;

/** parseArgs result keys that are not user errors. */
const KNOWN_KEYS = new Set([
  "_",
  "json",
  "per-repo",
  "help",
  "version",
  "build-index",
  "scan",
  "since",
  "author",
  "html",
  "h",
  "V",
]);

export interface CliArgs {
  paths: string[];
  scan?: string;
  json: boolean;
  perRepo: boolean;
  since?: string;
  author?: string;
  html?: string;
  buildIndex: boolean;
  help: boolean;
  version: boolean;
}

export function parseCli(argv: readonly string[]): CliArgs | { error: string } {
  let args;
  try {
    args = parseArgs(argv, {
      boolean: ["json", "per-repo", "help", "version", "build-index"],
      string: ["scan", "since", "author", "html"],
      alias: { h: "help", V: "version" },
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
  // @std/cli is non-strict: unknown flags surface as extra keys, so reject them here.
  const unknown = Object.keys(args).filter((key) => !KNOWN_KEYS.has(key));
  if (unknown.length > 0) return { error: `Unknown option: --${unknown[0]}` };
  for (const flag of ["scan", "since", "author", "html"] as const) {
    if (args[flag] === "") return { error: `Missing value for --${flag}` };
  }
  return {
    paths: args._.map(String),
    scan: args.scan,
    json: !!args.json,
    perRepo: !!args["per-repo"],
    since: args.since,
    author: args.author,
    html: args.html,
    buildIndex: !!args["build-index"],
    help: !!args.help,
    version: !!args.version,
  };
}

export const HELP =
  `git ai-stats: share of your commits co-authored by AI, by harness / model / family.

Usage:
  git ai-stats                  current repo
  git ai-stats PATH...          specific repos
  git ai-stats --scan DIR       every git repo under DIR (depth 3)
  options: --json  --per-repo  --since 2026-01-01  --author REGEX
           --html FILE   write a self-contained dashboard (opens nowhere; just a file)
           --build-index scan Claude Code / Codex / pi session logs for the commits each
                         harness created (git's "[branch sha] subject" output) and save
                         ~/.local/share/ai-stats/session-index.json. Later runs use it to
                         attribute commits whose label is missing or "unknown" (marked inferred).

Counts non-merge commits on all branches whose author email matches --author
(default: ~/.config/ai-stats/authors.txt, AI_STATS_AUTHORS override, else
git config user.email). Reads \`Co-Authored-By:\` lines, including old ones
written with a literal \\n, and normalizes historical labels to the current
convention: \`Co-Authored-By: <harness> (<model>) <vendor address>\`, e.g.
Claude (opus 5.5) <noreply@anthropic.com>, Codex (gpt-6.2 astra) <noreply@openai.com>,
Ollama/PI (glm-5.3) <noreply@pensi.work>.

  -h, --help        show this help
  -V, --version     show version`;

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
}

export const stdIo: CliIo = {
  out: (text) => console.log(text),
  err: (text) => console.error(text),
};

/** Scan repos, dedupe commits by SHA across clones, and summarize. */
function scanRepos(
  repos: string[],
  authorRe: RegExp,
  since: string | undefined,
): { rows: CommitRow[]; per: Record<string, Summary> } {
  const index = loadSessionIndex(INDEX_PATH);
  const rows: CommitRow[] = [];
  const per: Record<string, Summary> = {};
  const seen = new Set<string>();
  for (const repo of repos) {
    // Same commit in two clones counts once (by SHA).
    const fresh = repoCommits(repo, authorRe, since, index).filter((row) => !seen.has(row.sha));
    for (const row of fresh) seen.add(row.sha);
    if (fresh.length) {
      per[basename(resolve(repo))] = summarize(fresh);
      rows.push(...fresh);
    }
  }
  return { rows, per };
}

/** JSON like Python's json.dumps(indent=2): round(x, 1) results are floats, so 100
 * serializes as 100.0, not 100. Only ai_pct / ai_lines_pct are non-integers. */
function pyJson(value: unknown): string {
  const marked = JSON.stringify(
    value,
    (key, v) =>
      (key === "ai_pct" || key === "ai_lines_pct") && typeof v === "number"
        ? `@@FLOAT:${v.toFixed(1)}@@`
        : v,
    2,
  );
  return marked.replace(/"@@FLOAT:([0-9.]+)@@"/g, "$1");
}

export async function run(argv: readonly string[], io: CliIo): Promise<number> {
  const parsed = parseCli(argv);
  if ("error" in parsed) {
    io.err(
      `CLI_USAGE ${parsed.error} Nothing was run. See: git ai-stats --help`,
    );
    return EXIT_USAGE;
  }
  if (parsed.help) {
    io.out(HELP);
    return 0;
  }
  if (parsed.version) {
    io.out(`git-ai-stats ${VERSION} (deno)`);
    return 0;
  }
  if (parsed.buildIndex) {
    buildSessionIndex();
    return 0;
  }
  const repos = parsed.scan
    ? findRepos(parsed.scan)
    : parsed.paths.length > 0
    ? parsed.paths
    : ["."];
  const authorRe = new RegExp(
    parsed.author ?? await defaultAuthorRegex(),
    "i",
  );
  const { rows, per } = scanRepos(repos, authorRe, parsed.since);
  const total: Totals = { ...summarize(rows), repos: Object.keys(per).length };
  if (parsed.html) {
    await Deno.writeTextFile(
      parsed.html,
      renderHtml(total, per, parsed.scan ?? repos.join(", ")),
    );
    io.out(`wrote ${parsed.html}`);
    return 0;
  }
  if (parsed.json) {
    io.out(
      pyJson(parsed.perRepo ? { total, repos: per } : { total }),
    );
    return 0;
  }
  if (parsed.perRepo) {
    // Python: sorted(per.items(), key=lambda kv: -kv[1]["commits"]).
    const byCommits = Object.entries(per).sort(([, a], [, b]) => b.commits - a.commits);
    for (const [name, s] of byCommits) {
      io.out(renderTextReport(name, s));
    }
    io.out("");
  }
  io.out(renderTextReport(`TOTAL across ${total.repos} repo(s)`, total));
  return 0;
}

if (import.meta.main) {
  Deno.exit(await run(Deno.args, stdIo));
}

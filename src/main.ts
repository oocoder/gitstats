/** Single-entry gitstats CLI for AI contribution reports and dashboards. */
import { parseArgs } from "jsr:@std/cli@^1";
import { basename, dirname, resolve } from "jsr:@std/path@^1";
import { buildSessionIndex, INDEX_PATH, loadSessionIndex } from "./index.ts";
import { defaultAuthorRegex, findRepos, repoCommits } from "./git.ts";
import { summarize } from "./summarize.ts";
import { renderTextReport } from "./report.ts";
import { renderHtml } from "./render.ts";
import type { CommitRow, Summary, Totals } from "./types.ts";

export const VERSION = "3.0.0";
/** Usage errors exit 2; runtime failures exit 1. */
export const EXIT_USAGE = 2;
const DEFAULT_DASHBOARD = `${
  Deno.env.get("HOME") ?? ""
}/.local/share/ai-stats/ai-contribution.html`;

/** parseArgs result keys that are not user errors. */
const KNOWN_KEYS = new Set([
  "_",
  "json",
  "per-repo",
  "help",
  "version",
  "scan",
  "since",
  "author",
  "html",
  "h",
  "V",
]);

export interface ReportArgs {
  command: "report";
  paths: string[];
  scan?: string;
  json: boolean;
  perRepo: boolean;
  since?: string;
  author?: string;
  html?: string;
  help: boolean;
  version: boolean;
  helpScope?: string;
}
export type CliArgs =
  | { command: "overview"; help: true }
  | { command: "index"; help: false }
  | { command: "dashboard"; dir: string; help: false }
  | ReportArgs
  | { error: string };

/** Help is data so each scope can be tested and rendered independently. */
export const HELP: Record<string, string> = {
  overview:
    `gitstats 3.0.0 (deno)\n\nUsage:\n  gitstats ai [PATHS...]       report AI co-authorship\n\nCommands:\n  ai                           text report (default: current repo)\n  ai dashboard [DIR]           rebuild index, scan DIR, write and open dashboard\n  ai index                     rebuild the session index\n\nRun gitstats ai --help for report options.`,
  ai:
    `gitstats ai: AI co-authorship report\n\nUsage:\n  gitstats ai [PATHS...]\n  gitstats ai dashboard [DIR]\n  gitstats ai index\n\nOptions:\n  --json                 machine-readable report\n  --per-repo             include each repository\n  --since DATE           include commits since DATE\n  --author REGEX         match author email\n  --html FILE            write a self-contained dashboard\n  --scan DIR             scan every git repo under DIR (depth 3)\n  -h, --help             show this help`,
  dashboard:
    `gitstats ai dashboard: rebuild the session index and open a dashboard\n\nUsage:\n  gitstats ai dashboard [DIR]\n\nDIR defaults to ~/projects.`,
  index: `gitstats ai index: rebuild the session index\n\nUsage:\n  gitstats ai index`,
};

export function parseCli(argv: readonly string[]): CliArgs {
  if (argv.length === 0) return { command: "overview", help: true };
  if (argv[0] === "--help" || argv[0] === "-h") return { command: "overview", help: true };
  if (argv[0] === "--version" || argv[0] === "-V") {
    return {
      command: "report",
      paths: [],
      json: false,
      perRepo: false,
      help: false,
      version: true,
    };
  }
  if (argv[0] !== "ai") return { error: `Unknown command: ${argv[0]}` };
  const rest = argv.slice(1);
  if (rest[0] === "dashboard" || rest[0] === "index") {
    const command = rest[0];
    const positional = rest.slice(1).filter((arg) => !arg.startsWith("-"));
    const allowedHelp = rest.length === 2 && (rest[1] === "--help" || rest[1] === "-h");
    if (rest.some((arg) => arg.startsWith("-") && !allowedHelp)) {
      return { error: `Unknown option: ${rest.find((arg) => arg.startsWith("-"))}` };
    }
    if (command === "index" && (positional.length || rest.length > (allowedHelp ? 2 : 1))) {
      return { error: "Unexpected argument for index" };
    }
    if (command === "dashboard" && positional.length > 1) {
      return { error: "Too many dashboard paths" };
    }
    if (allowedHelp) {
      return {
        command: "report",
        paths: [],
        json: false,
        perRepo: false,
        help: true,
        version: false,
        helpScope: command,
      };
    }
    return command === "index" ? { command: "index", help: false } : {
      command: "dashboard",
      dir: positional[0] ?? `${Deno.env.get("HOME") ?? ""}/projects`,
      help: false,
    };
  }
  if (rest[0] === "--help" || rest[0] === "-h") {
    return {
      command: "report",
      paths: [],
      json: false,
      perRepo: false,
      help: true,
      version: false,
    };
  }
  let args;
  try {
    args = parseArgs(rest, {
      boolean: ["json", "per-repo", "help", "version"],
      string: ["scan", "since", "author", "html"],
      alias: { h: "help", V: "version" },
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
  const unknown = Object.keys(args).filter((key) => !KNOWN_KEYS.has(key));
  if (unknown.length) return { error: `Unknown option: --${unknown[0]}` };
  for (const flag of ["scan", "since", "author", "html"] as const) {
    if (args[flag] === "") return { error: `Missing value for --${flag}` };
  }
  return {
    command: "report",
    paths: args._.map(String),
    scan: args.scan,
    json: !!args.json,
    perRepo: !!args["per-repo"],
    since: args.since,
    author: args.author,
    html: args.html,
    help: !!args.help,
    version: !!args.version,
  };
}

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
  open?: (file: string) => void;
  buildIndex?: () => void;
  dashboardFile?: string;
}
export const stdIo: CliIo = {
  out: (text) => console.log(text),
  err: (text) => console.error(text),
  open: (file) => {
    new Deno.Command("open", { args: [file], stdout: "null", stderr: "null" }).outputSync();
  },
  buildIndex: () => buildSessionIndex(),
};

function scanRepos(repos: string[], authorRe: RegExp, since: string | undefined): {
  rows: CommitRow[];
  per: Record<string, Summary>;
} {
  const index = loadSessionIndex(INDEX_PATH);
  const rows: CommitRow[] = [];
  const per: Record<string, Summary> = {};
  const seen = new Set<string>();
  for (const repo of repos) {
    const fresh = repoCommits(repo, authorRe, since, index).filter((row) => !seen.has(row.sha));
    for (const row of fresh) seen.add(row.sha);
    if (fresh.length) {
      per[basename(resolve(repo))] = summarize(fresh);
      rows.push(...fresh);
    }
  }
  return { rows, per };
}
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
    io.err(`CLI_USAGE ${parsed.error}. Nothing was run. See: gitstats --help`);
    return EXIT_USAGE;
  }
  if (parsed.command === "overview") {
    io.out(HELP.overview);
    return 0;
  }
  if (parsed.command === "index") {
    (io.buildIndex ?? (() => buildSessionIndex()))();
    return 0;
  }
  if (parsed.command === "dashboard") {
    (io.buildIndex ?? (() => buildSessionIndex()))();
    const output = io.dashboardFile ?? DEFAULT_DASHBOARD;
    const { rows, per } = scanRepos(
      findRepos(parsed.dir),
      new RegExp(await defaultAuthorRegex(), "i"),
      undefined,
    );
    const total: Totals = { ...summarize(rows), repos: Object.keys(per).length };
    await Deno.mkdir(dirname(output), { recursive: true });
    await Deno.writeTextFile(output, renderHtml(total, per, parsed.dir));
    io.out(`wrote ${output}`);
    try {
      io.open?.(output);
    } catch { /* Opening the generated file is best effort. */ }
    return 0;
  }
  if (parsed.help) {
    io.out(HELP[parsed.helpScope ?? "ai"]);
    return 0;
  }
  if (parsed.version) {
    io.out(`gitstats ${VERSION} (deno)`);
    return 0;
  }
  const repos = parsed.scan ? findRepos(parsed.scan) : parsed.paths.length ? parsed.paths : ["."];
  const authorRe = new RegExp(parsed.author ?? await defaultAuthorRegex(), "i");
  const { rows, per } = scanRepos(repos, authorRe, parsed.since);
  const total: Totals = { ...summarize(rows), repos: Object.keys(per).length };
  if (parsed.html) {
    await Deno.writeTextFile(parsed.html, renderHtml(total, per, parsed.scan ?? repos.join(", ")));
    io.out(`wrote ${parsed.html}`);
  } else if (parsed.json) io.out(pyJson(parsed.perRepo ? { total, repos: per } : { total }));
  else {
    if (parsed.perRepo) {
      const byCommits = Object.entries(per).sort(([, a], [, b]) => b.commits - a.commits);
      for (const [name, summary] of byCommits) io.out(renderTextReport(name, summary));
      io.out("");
    }
    io.out(renderTextReport(`TOTAL across ${total.repos} repo(s)`, total));
  }
  return 0;
}

if (import.meta.main) Deno.exit(await run(Deno.args, stdIo));

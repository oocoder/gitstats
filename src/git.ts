import type { CommitRow } from "./types.ts";
import { BULK_FILE_LINES } from "./types.ts";
import { analyzeCommit, type RawCommit } from "./commit.ts";
import { CliError, EXIT_USAGE } from "./errors.ts";
const LOCKFILE =
  /(^|\/)(package-lock\.json|deno\.lock|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|go\.sum)$|\.min\.(js|css)$/;

function gitOutput(path: string, args: string[]): { out: string } | { error: string } {
  const result = new Deno.Command("git", {
    args: ["-C", path, ...args],
    stdout: "piped",
    stderr: "piped",
  }).outputSync();
  if (result.success) return { out: new TextDecoder().decode(result.stdout) };
  return { error: new TextDecoder().decode(result.stderr).trim().split("\n")[0] };
}

export function repoLines(
  path: string,
  since: string | undefined,
): Record<string, number> {
  const args = ["log", "--all", "--no-merges", "--numstat", "--format=%x1e%H"];
  if (since) args.splice(1, 0, `--since=${since}`);
  const read = gitOutput(path, args);
  if ("error" in read) return {};
  const out = read.out;
  const lines: Record<string, number> = {};
  for (const rec of out.split("\x1e")) {
    const clean = rec.replace(/^\n+|\n+$/g, "");
    if (!clean) continue;
    const [sha, ...stats] = clean.split("\n");
    let count = 0;
    for (const stat of stats) {
      const fields = stat.split("\t");
      if (fields.length < 3 || fields[0] === "-" || LOCKFILE.test(fields[2])) {
        continue;
      }
      const changed = Number(fields[0]) + Number(fields[1]);
      if (changed <= BULK_FILE_LINES) count += changed;
    }
    lines[sha.trim()] = count;
  }
  return lines;
}

export function repoCommits(
  path: string,
  authorRe: RegExp,
  since: string | undefined,
): CommitRow[] {
  const raw = repoRawCommits(path, since);
  if (raw === null) return [];
  return raw.map((raw) => analyzeCommit(raw, authorRe)).filter(
    (row): row is CommitRow => row !== null,
  );
}

/** Read raw commit fields from git, or null when the repo could not be read
 * (then `failure` receives git's reason, when there is one). Classification is
 * handled by commit.ts. An empty repo reads as an empty list, not a failure. */
export function repoRawCommits(
  path: string,
  since: string | undefined,
  failure?: (reason: string) => void,
): RawCommit[] | null {
  const args = [
    "log",
    "--all",
    "--no-merges",
    "--date=format:%Y-%m",
    "--format=%H%x1f%ae%x1f%ad%x1f%B%x1e",
  ];
  if (since) args.splice(1, 0, `--since=${since}`);
  let out: string;
  try {
    const read = gitOutput(path, args);
    if ("error" in read) {
      failure?.(read.error);
      return null;
    }
    out = read.out;
  } catch (error) {
    failure?.(error instanceof Error ? error.message : "git could not be run");
    return null;
  }
  const rows: Omit<RawCommit, "lines">[] = [];
  for (const rec of out.split("\x1e")) {
    const parts = rec.replace(/^\n+|\n+$/g, "").split("\x1f");
    if (parts.length < 4) continue;
    const [sha, email, month, ...bodyParts] = parts;
    const body = bodyParts.join("\x1f").replaceAll("\\n", "\n");
    rows.push({ sha, email, month, body });
  }
  if (rows.length === 0) return [];
  const lines = repoLines(path, since);
  return rows.map((row) => ({ ...row, lines: lines[row.sha] ?? 0 }));
}

export function findRepos(root: string): string[] {
  const expanded = root === "~"
    ? Deno.env.get("HOME") ?? root
    : root.startsWith("~/")
    ? `${Deno.env.get("HOME") ?? ""}/${root.slice(2)}`
    : root;
  const base = expanded.replace(/\/$/, "");
  const found: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 3) return;
    let entries: Deno.DirEntry[];
    try {
      entries = [...Deno.readDirSync(dir)];
    } catch {
      return;
    }
    const dirs = entries.filter((entry) =>
      entry.isDirectory && entry.name !== ".git" &&
      !["node_modules", ".work", "vendor"].includes(entry.name)
    );
    if (entries.some((entry) => entry.name === ".git" && entry.isDirectory)) {
      found.push(dir);
    }
    for (const entry of dirs) walk(`${dir}/${entry.name}`, depth + 1);
  };
  walk(base || "/", 0);
  return found;
}

export const DEFAULT_AUTHORS_FILE = "~/.config/gitstats/authors.txt";

/** Where the author patterns came from, and the path to show in messages. */
export interface Authors {
  /** One regular expression per line of the file, or one escaped address. */
  lines: string[];
  /** The authors file as named to the user (not expanded). */
  path: string;
  /** Set when the file gave nothing and git config user.email stood in. */
  fallback?: { reason: "missing" | "empty"; email: string };
}

/** Expand a leading `~` or `~/` against HOME, at call time. */
export function expandHome(path: string): string {
  const home = Deno.env.get("HOME") ?? "";
  if (path === "~") return home || path;
  if (path.startsWith("~/")) return `${home}/${path.slice(2)}`;
  return path;
}

function gitEmail(): string {
  try {
    const result = new Deno.Command("git", {
      args: ["config", "--global", "user.email"],
      stdout: "piped",
      stderr: "null",
    }).outputSync();
    return result.success ? new TextDecoder().decode(result.stdout).trim() : "";
  } catch {
    return "";
  }
}

/** Read the authors file. A missing or empty file falls back to the git
 * config address; an unreadable GITSTATS_AUTHORS path, or no address at all,
 * is a usage error. Every pattern must compile on its own. */
export async function resolveAuthors(): Promise<Authors> {
  // An empty value is what a shell leaves for "unset" and names nothing.
  const given = Deno.env.get("GITSTATS_AUTHORS")?.trim() || undefined;
  const path = given ?? DEFAULT_AUTHORS_FILE;
  let text: string | null = null;
  try {
    text = await Deno.readTextFile(expandHome(path));
  } catch {
    text = null;
  }
  const lines = (text ?? "").split(/\r?\n/).filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => line.trim());
  if (lines.length === 0) {
    if (given !== undefined) {
      throw new CliError(
        `GITSTATS_AUTHORS points to ${given}, which could not be read. Nothing was run.`,
        EXIT_USAGE,
      );
    }
    const email = gitEmail();
    if (!email) {
      throw new CliError(
        "I could not tell which commits are yours. Add your email to " +
          `${DEFAULT_AUTHORS_FILE}. Nothing was run.`,
        EXIT_USAGE,
      );
    }
    return {
      lines: [email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")],
      path,
      fallback: { reason: text === null ? "missing" : "empty", email },
    };
  }
  for (const line of lines) {
    try {
      new RegExp(line, "i");
    } catch {
      throw new CliError(
        `Author pattern "${line}" is not a valid regular expression. Check ${path}. Nothing was run.`,
      );
    }
  }
  return { lines, path };
}

/** Turn author patterns into plain addresses for GitHub mode, which filters
 * server-side by exact address, so every pattern must read as one plain email
 * once its regex decoration is stripped. */
export async function authorEmails(authors?: Authors): Promise<string[]> {
  const { lines, path } = authors ?? await resolveAuthors();
  const emails: string[] = [];
  for (const line of lines) {
    // Anchors are decoration. Unescape escaped characters: in a literal line
    // the only backslashes ever escape regex metacharacters. Dots and plus
    // signs are the address's own characters; anything else that could change
    // a regex match, or the loss of the one @, rules the pattern out.
    const plain = line.replace(/^\^/, "").replace(/\$$/, "").replace(
      /\\(.)/g,
      "$1",
    );
    if (/[*?|()\[\]{}^$\\]/.test(plain) || !/^[^\s@]+@[^\s@]+$/.test(plain)) {
      throw new CliError(
        `Author pattern "${line}" is not a plain email. GitHub mode needs plain email addresses. Check ${path}.`,
      );
    }
    emails.push(plain);
  }
  return [...new Set(emails)];
}

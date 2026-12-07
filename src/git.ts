import type { CommitRow } from "./types.ts";
import { BULK_FILE_LINES } from "./types.ts";
import { analyzeCommit, type RawCommit } from "./commit.ts";
import type { SessionIndex } from "./index.ts";
const LOCKFILE =
  /(^|\/)(package-lock\.json|deno\.lock|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|go\.sum)$|\.min\.(js|css)$/;

function gitOutput(path: string, args: string[]): string | null {
  const result = new Deno.Command("git", {
    args: ["-C", path, ...args],
    stdout: "piped",
    stderr: "null",
  }).outputSync();
  return result.success ? new TextDecoder().decode(result.stdout) : null;
}

export function repoLines(
  path: string,
  since: string | undefined,
): Record<string, number> {
  const args = ["log", "--all", "--no-merges", "--numstat", "--format=%x1e%H"];
  if (since) args.splice(1, 0, `--since=${since}`);
  const out = gitOutput(path, args);
  if (out === null) return {};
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
  index: SessionIndex,
): CommitRow[] {
  return repoRawCommits(path, since).map((raw) => analyzeCommit(raw, authorRe, index)).filter((
    row,
  ): row is CommitRow => row !== null);
}

/** Read raw commit fields from git. Classification is handled by commit.ts. */
export function repoRawCommits(
  path: string,
  since: string | undefined,
): RawCommit[] {
  const args = [
    "log",
    "--all",
    "--no-merges",
    "--date=format:%Y-%m",
    "--format=%H%x1f%ae%x1f%ad%x1f%B%x1e",
  ];
  if (since) args.splice(1, 0, `--since=${since}`);
  const out = gitOutput(path, args);
  if (out === null) return [];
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

async function authorLines(
  authorsFile: string = Deno.env.get("GITSTATS_AUTHORS") ??
    "~/.config/gitstats/authors.txt",
): Promise<string[]> {
  const path = authorsFile === "~"
    ? Deno.env.get("HOME") ?? authorsFile
    : authorsFile.startsWith("~/")
    ? `${Deno.env.get("HOME") ?? ""}/${authorsFile.slice(2)}`
    : authorsFile;
  try {
    const lines = (await Deno.readTextFile(path)).split(/\r?\n/).filter((
      line,
    ) => line.trim() && !line.startsWith("#")).map((line) => line.trim());
    if (lines.length) return lines;
  } catch { /* Fall back to git configuration. */ }
  const result = new Deno.Command("git", {
    args: ["config", "user.email"],
    stdout: "piped",
    stderr: "null",
  }).outputSync();
  const email = result.success ? new TextDecoder().decode(result.stdout).trim() : "";
  return email ? [email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")] : [".*"];
}

export async function defaultAuthorRegex(): Promise<string> {
  return (await authorLines()).join("|");
}

/** Resolve authors using the same file and git-config fallback as local scans.
 * GitHub mode filters server-side by exact address, so every pattern must
 * read as one plain email once its regex decoration is stripped. */
export async function authorEmails(): Promise<string[]> {
  const lines = await authorLines();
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
      throw new Error(
        `Author pattern "${line}" is not a plain email. GitHub mode needs plain email addresses.`,
      );
    }
    emails.push(plain);
  }
  return [...new Set(emails)];
}

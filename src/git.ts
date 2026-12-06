import type { Attribution, CommitRow } from "./types.ts";
import { BULK_FILE_LINES } from "./types.ts";
import { canon, classifyCoAuthor } from "./classify.ts";
import type { SessionIndex } from "./index.ts";

const BOT_HARNESS = new Map([[
  String.raw`dsf@noreply\.pensi\.work|dsf-general-resolver@(localhost|invalid)`,
  "DSF",
]]);
const TRAILER = /co-authored-by:\s*([^<\n]*?)\s*<([^>]*)>/gi;
const LOCKFILE =
  /(^|\/)(package-lock\.json|deno\.lock|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|go\.sum)$|\.min\.(js|css)$/;
const WEAK = new Set([
  "unknown tool\0unknown model",
  "Codex\0unknown model",
  "PI\0unknown model",
  "Ollama/PI\0unknown model",
]);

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
  const rows: Array<Omit<CommitRow, "lines">> = [];
  for (const rec of out.split("\x1e")) {
    const parts = rec.replace(/^\n+|\n+$/g, "").split("\x1f");
    if (parts.length < 4) continue;
    const [sha, email, month, ...bodyParts] = parts;
    authorRe.lastIndex = 0;
    if (!authorRe.test(email)) continue;
    const body = bodyParts.join("\x1f").replaceAll("\\n", "\n");
    const ai: Attribution[] = [];
    TRAILER.lastIndex = 0;
    for (const match of body.matchAll(TRAILER)) {
      const classified = classifyCoAuthor(match[1], match[2]);
      if (classified) ai.push(canon(...classified));
    }
    let inferred = false;
    const weak = ai.length > 0 &&
      (WEAK.has(`${ai[0][0]}\0${ai[0][1]}`) || ai[0][0] === "unknown tool");
    if (ai.length === 0 || weak) {
      const hit = index.lookup(sha, body.split("\n", 1)[0]);
      if (
        hit &&
        (ai.length === 0 || ai[0][0] === "unknown tool" ||
          ai[0][0] === hit[0] ||
          (ai[0][0].endsWith("PI") && hit[0].endsWith("PI")))
      ) {
        ai.unshift(hit);
        inferred = true;
      }
    }
    if (ai.length === 0) {
      for (const [pattern, harness] of BOT_HARNESS) {
        if (new RegExp(`^(?:${pattern})$`, "i").test(email)) {
          ai.push([harness, "unknown model"]);
        }
      }
    }
    rows.push({ sha, ai, month, inferred });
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

export async function defaultAuthorRegex(
  authorsFile: string = Deno.env.get("AI_STATS_AUTHORS") ??
    "~/.config/ai-stats/authors.txt",
): Promise<string> {
  const path = authorsFile === "~"
    ? Deno.env.get("HOME") ?? authorsFile
    : authorsFile.startsWith("~/")
    ? `${Deno.env.get("HOME") ?? ""}/${authorsFile.slice(2)}`
    : authorsFile;
  try {
    const lines = (await Deno.readTextFile(path)).split(/\r?\n/).filter((
      line,
    ) => line.trim() && !line.startsWith("#")).map((line) => line.trim());
    if (lines.length) return lines.join("|");
  } catch { /* Fall back to git configuration. */ }
  const result = new Deno.Command("git", {
    args: ["config", "user.email"],
    stdout: "piped",
    stderr: "null",
  }).outputSync();
  const email = result.success
    ? new TextDecoder().decode(result.stdout).trim()
    : "";
  return email ? email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : ".*";
}

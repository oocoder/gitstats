import { basename, resolve } from "jsr:@std/path@^1";
import { analyzeCommit } from "./commit.ts";
import { repoRawCommits } from "./git.ts";
import { summarize } from "./summarize.ts";
import type { CommitRow, Summary } from "./types.ts";

export interface Collection {
  rows: CommitRow[];
  per: Record<string, Summary>;
  /** Repos that could not be read, by name. Their commits are missing. */
  failed: string[];
  /** Why the last of those failed, when the reader said. */
  lastError?: string;
}

/** Collect local commits, dedupe clones, and summarize each repo. A repo git
 * cannot read is listed in `failed` and contributes nothing. */
export function collect(
  repos: readonly string[],
  authorRe: RegExp,
  progress: (text: string) => void,
): Collection {
  const rows: CommitRow[] = [];
  const per: Record<string, Summary> = {};
  const failed: string[] = [];
  const seen = new Set<string>();
  let lastError: string | undefined;
  for (const [repoIndex, repo] of repos.entries()) {
    const name = basename(resolve(repo));
    progress(`Reading ${name} (${repoIndex + 1}/${repos.length}).`);
    const raw = repoRawCommits(repo, undefined, (reason) => lastError = reason);
    if (raw === null) {
      failed.push(name);
      continue;
    }
    const fresh = raw.map((c) => analyzeCommit(c, authorRe))
      .filter((row): row is CommitRow => row !== null && !seen.has(row.sha));
    for (const row of fresh) seen.add(row.sha);
    if (fresh.length) {
      per[name] = summarize(fresh);
      rows.push(...fresh);
    }
  }
  return { rows, per, failed, lastError };
}

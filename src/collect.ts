import { basename, resolve } from "jsr:@std/path@^1";
import { analyzeCommit } from "./commit.ts";
import { repoRawCommits } from "./git.ts";
import type { SessionIndex } from "./index.ts";
import { summarize } from "./summarize.ts";
import type { CommitRow, Summary } from "./types.ts";

export interface Collection {
  rows: CommitRow[];
  per: Record<string, Summary>;
}

/** Collect local commits, dedupe clones, and summarize each repo. */
export function collect(
  repos: readonly string[],
  authorRe: RegExp,
  index: SessionIndex,
  progress: (text: string) => void,
): Collection {
  const rows: CommitRow[] = [];
  const per: Record<string, Summary> = {};
  const seen = new Set<string>();
  for (const [repoIndex, repo] of repos.entries()) {
    progress(`Reading ${basename(resolve(repo))} (${repoIndex + 1}/${repos.length}).`);
    const fresh = repoRawCommits(repo, undefined).map((raw) => analyzeCommit(raw, authorRe, index))
      .filter((row): row is CommitRow => row !== null && !seen.has(row.sha));
    for (const row of fresh) seen.add(row.sha);
    if (fresh.length) {
      per[basename(resolve(repo))] = summarize(fresh);
      rows.push(...fresh);
    }
  }
  return { rows, per };
}

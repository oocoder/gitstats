import { dirname } from "jsr:@std/path@^1";
import type { RawCommit } from "./commit.ts";
import { HISTORY_QUERY, REPOSITORIES_QUERY, request } from "./github.ts";
import type { Fetcher, RepoMeta } from "./github.ts";
import type { Collection } from "./collect.ts";
import { analyzeCommit } from "./commit.ts";
import { summarize } from "./summarize.ts";
import type { CommitRow, Summary } from "./types.ts";

const VERSION = 1;
interface CachedRepo {
  name: string;
  branch: string;
  head: string;
  count: number;
  commits: RawCommit[];
}
interface CacheFile {
  version: number;
  login: string;
  repos: Record<string, CachedRepo>;
}
export interface SyncReceipt {
  syncedAt: string;
  checked: number;
  added: number;
  cached: number;
  shortfall?: string;
}
export interface RemoteCollection extends Collection {
  repos: RepoMeta[];
  receipt: SyncReceipt;
}

function obj(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Invalid GitHub response.");
  }
  return value as Record<string, unknown>;
}
function parseCache(text: string, login: string): CacheFile | null {
  try {
    const value = obj(JSON.parse(text));
    if (value.version !== VERSION || value.login !== login) return null;
    return value as unknown as CacheFile;
  } catch {
    return null;
  }
}
export async function loadSyncCache(path: string, login: string): Promise<CacheFile | null> {
  try {
    return parseCache(await Deno.readTextFile(path), login);
  } catch {
    return null;
  }
}
async function save(path: string, cache: CacheFile): Promise<void> {
  await Deno.mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await Deno.writeTextFile(temp, JSON.stringify(cache), { mode: 0o600 });
    await Deno.chmod(temp, 0o600);
    await Deno.rename(temp, path);
    await Deno.chmod(path, 0o600);
  } finally {
    try {
      await Deno.remove(temp);
    } catch { /* Renamed or absent. */ }
  }
}
function pageInfo(
  value: unknown,
): { nodes: unknown[]; next: boolean; cursor: string | null; count: number } {
  const c = obj(value), info = obj(c.pageInfo);
  if (
    !Array.isArray(c.nodes) || typeof info.hasNextPage !== "boolean" ||
    typeof c.totalCount !== "number"
  ) throw new Error("Invalid GitHub page.");
  const cursor = info.endCursor === null
    ? null
    : typeof info.endCursor === "string"
    ? info.endCursor
    : null;
  return { nodes: c.nodes, next: info.hasNextPage, cursor, count: c.totalCount };
}
function asRepo(value: unknown): RepoMeta | null {
  const n = obj(value);
  if (n.defaultBranchRef === null) return null;
  const b = obj(n.defaultBranchRef), t = obj(b.target);
  if (![n.id, n.nameWithOwner, b.name, t.oid].every((x) => typeof x === "string")) {
    throw new Error("Invalid repository metadata.");
  }
  return {
    id: n.id as string,
    name: n.nameWithOwner as string,
    branch: b.name as string,
    head: t.oid as string,
    isArchived: n.isArchived === true,
    isFork: n.isFork === true,
  };
}
function asRaw(value: unknown): RawCommit | null {
  const n = obj(value), parents = obj(n.parents);
  if (parents.totalCount !== 1) return null;
  const author = obj(n.author), date = author.date;
  if (
    typeof n.oid !== "string" || typeof author.email !== "string" || typeof date !== "string" ||
    typeof n.message !== "string" || typeof n.additions !== "number" ||
    typeof n.deletions !== "number"
  ) throw new Error("Invalid commit.");
  return {
    sha: n.oid,
    email: author.email,
    month: date.slice(0, 7),
    body: n.message,
    lines: n.additions + n.deletions,
  };
}
export async function syncRemote(
  fetcher: Fetcher,
  cachePath: string,
  login: string,
  emails: readonly string[],
  authorRe: RegExp,
  onProgress?: (checked: number, added: number) => void,
): Promise<RemoteCollection> {
  const old = await loadSyncCache(cachePath, login);
  const cache: CacheFile = old ?? { version: VERSION, login, repos: {} };
  const repos: RepoMeta[] = [];
  let after: string | null = null;
  do {
    const data = await request(fetcher, REPOSITORIES_QUERY, { after });
    const viewer = obj(data.viewer), listing = pageInfo(viewer.repositories);
    for (const node of listing.nodes) {
      const repo = asRepo(node);
      if (repo) repos.push(repo);
    }
    after = listing.next ? listing.cursor : null;
    if (listing.next && !after) throw new Error("GitHub omitted a repository page cursor.");
  } while (after !== null);
  const rows: CommitRow[] = [],
    per: Record<string, Summary> = {},
    failed: string[] = [],
    receipt: SyncReceipt = { syncedAt: "", checked: 0, added: 0, cached: 0 };
  let lastError: string | undefined;
  const addedOids = new Set<string>();
  const present = new Set(repos.map((r) => r.id));
  const seen = new Set<string>();
  // After three repos fail in a row, stop asking: the rest that need a
  // refresh are counted as failed without a request.
  let consecutiveFailures = 0;
  let halted: string | undefined;
  for (const repo of repos) {
    receipt.checked++;
    const prior = cache.repos[repo.id];
    let raw = prior?.commits ?? [];
    const stale = !prior || prior.head !== repo.head || prior.branch !== repo.branch;
    if (halted !== undefined && stale) {
      failed.push(repo.name);
      raw = prior?.commits ?? [];
    } else if (stale) {
      /** One walk over email-filtered history. Stops at the first page whose
       * commits are all cached (the tail is confirmed intact) unless `full`
       * forces a complete walk, which is how rewrites are detected. `all` is
       * every commit walked; `fresh` is the ones the cache lacks. */
      const walk = async (full: boolean): Promise<{
        all: RawCommit[];
        fresh: RawCommit[];
        total: number;
        earlyStop: boolean;
      }> => {
        const known = new Set((prior?.commits ?? []).map((c) => c.sha));
        const all: RawCommit[] = [];
        const fresh: RawCommit[] = [];
        let cursor: string | null = null;
        let total = 0;
        let earlyStop = false;
        do {
          const [owner, name] = repo.name.split("/", 2);
          const data = await request(fetcher, HISTORY_QUERY, {
            owner,
            name,
            emails: [...emails],
            after: cursor,
          });
          const repository = obj(data.repository),
            branch = obj(repository.defaultBranchRef),
            target = obj(branch.target);
          const page = pageInfo(obj(target.history));
          total = page.count;
          const pageRows = page.nodes.map(asRaw).filter((c): c is RawCommit => c !== null);
          for (const c of pageRows) {
            all.push(c);
            if (!known.has(c.sha)) fresh.push(c);
          }
          if (!full && pageRows.length > 0 && pageRows.every((c) => known.has(c.sha))) {
            earlyStop = true;
            break;
          }
          cursor = page.next ? page.cursor : null;
          if (page.next && !cursor) throw new Error("GitHub omitted a history page cursor.");
        } while (cursor !== null);
        return { all, fresh, total, earlyStop };
      };
      try {
        let fetched = await walk(false);
        if (
          prior && fetched.earlyStop && fetched.total < prior.count
        ) {
          // History shrank above the stop: a rewrite removed commits. Walk it
          // all and replace, so ghosts never survive in the cache.
          fetched = await walk(true);
        }
        if (fetched.earlyStop && prior) raw = [...fetched.fresh, ...prior.commits];
        else raw = fetched.all;
        for (const commit of fetched.fresh) addedOids.add(commit.sha);
        receipt.added = addedOids.size;
        cache.repos[repo.id] = {
          name: repo.name,
          branch: repo.branch,
          head: repo.head,
          count: fetched.total,
          commits: raw,
        };
        await save(cachePath, cache);
        consecutiveFailures = 0;
      } catch (error) {
        // Keep what an earlier sync saved for this repo, if anything; a repo
        // never synced has nothing to show.
        failed.push(repo.name);
        lastError = error instanceof Error ? error.message : "GitHub request failed.";
        raw = prior?.commits ?? [];
        consecutiveFailures++;
        if (consecutiveFailures >= 3) halted = lastError;
      }
    }
    // Same cross-repo dedupe as the local scan: one commit, one count, even
    // when a fork repeats its upstream's history.
    const fresh = raw.map((c) => analyzeCommit(c, authorRe)).filter(
      (r): r is CommitRow => r !== null && !seen.has(r.sha),
    );
    for (const row of fresh) seen.add(row.sha);
    if (fresh.length) {
      per[repo.name] = summarize(fresh);
      rows.push(...fresh);
    }
    onProgress?.(receipt.checked, receipt.added);
  }
  if (failed.length) {
    const count = `${failed.length} ${failed.length === 1 ? "repository" : "repositories"}`;
    receipt.shortfall =
      `${count} could not be read this time. Commits saved from an earlier sync are shown where there are any; the rest are missing.`;
  }
  for (const id of Object.keys(cache.repos)) if (!present.has(id)) delete cache.repos[id];
  receipt.cached = Math.max(0, rows.length - receipt.added);
  await save(cachePath, cache);
  receipt.syncedAt = new Date().toISOString();
  return { repos, rows, per, failed, lastError, receipt };
}

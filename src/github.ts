import type { RawCommit } from "./commit.ts";

export type Fetcher = (query: string, variables: Record<string, unknown>) => Promise<unknown>;

export interface RepoMeta {
  id: string;
  name: string;
  branch: string;
  head: string;
  isArchived: boolean;
  isFork: boolean;
}

export interface GitHubData {
  repos: RepoMeta[];
  commits: Record<string, RawCommit[]>;
}

interface GraphQLError {
  message: string;
  type?: string;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`GitHub returned an invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

function string(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`GitHub returned an invalid ${label}.`);
  return value;
}

function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`GitHub returned an invalid ${label}.`);
  return value;
}

function number(value: unknown, label: string): number {
  if (typeof value !== "number") throw new Error(`GitHub returned an invalid ${label}.`);
  return value;
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`GitHub returned an invalid ${label}.`);
  return value;
}

export const REPOSITORIES_QUERY = `query Repositories($after: String) {
  viewer {
    repositories(affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], first: 100, after: $after) {
      totalCount pageInfo { hasNextPage endCursor }
      nodes { id nameWithOwner isArchived isFork defaultBranchRef { name target { oid } } }
    }
  }
}`;

export const HISTORY_QUERY =
  `query History($owner: String!, $name: String!, $emails: [String!]!, $after: String) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef {
      target { ... on Commit {
        history(author: { emails: $emails }, first: 100, after: $after) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes { oid author { email date } message additions deletions committedDate parents { totalCount } }
        }
      } }
    }
  }
}`;

function errorsOf(root: Record<string, unknown>): GraphQLError[] {
  if (root.errors === undefined) return [];
  return array(root.errors, "errors").map((item) => {
    const e = record(item, "error");
    return {
      message: string(e.message, "error message"),
      type: typeof e.type === "string" ? e.type : undefined,
    };
  });
}

async function request(
  fetcher: Fetcher,
  query: string,
  variables: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  let response: unknown;
  try {
    response = await fetcher(query, variables);
  } catch (error) {
    const message = error instanceof Error ? error.message : "network error";
    if (/401|unauthorized|bad credentials/i.test(message)) {
      throw new Error(
        "I could not find your GitHub sign-in, so please sign in with gh or set GITHUB_TOKEN, then try again.",
      );
    }
    throw new Error(`GitHub request failed: ${message}`);
  }
  const root = record(response, "response");
  const errors = errorsOf(root);
  if (errors.length) {
    const message = errors[0].message;
    if (/401|unauthorized|bad credentials/i.test(message)) {
      throw new Error(
        "I could not find your GitHub sign-in, so please sign in with gh or set GITHUB_TOKEN, then try again.",
      );
    }
    throw new Error(`GitHub request failed: ${message}`);
  }
  return record(root.data, "data");
}

function connection(
  value: unknown,
  label: string,
): { nodes: unknown[]; hasNext: boolean; cursor: string | null; total: number } {
  const c = record(value, label);
  const page = record(c.pageInfo, `${label} page info`);
  const cursor = page.endCursor === null ? null : string(page.endCursor, `${label} cursor`);
  return {
    nodes: array(c.nodes, `${label} nodes`),
    hasNext: bool(page.hasNextPage, `${label} page flag`),
    cursor,
    total: number(c.totalCount, `${label} count`),
  };
}

function repoMeta(value: unknown): RepoMeta | null {
  const node = record(value, "repository");
  if (node.defaultBranchRef === null) return null;
  const branch = record(node.defaultBranchRef, "default branch");
  const target = record(branch.target, "branch target");
  return {
    id: string(node.id, "repository id"),
    name: string(node.nameWithOwner, "repository name"),
    branch: string(branch.name, "branch name"),
    head: string(target.oid, "head oid"),
    isArchived: bool(node.isArchived, "archive flag"),
    isFork: bool(node.isFork, "fork flag"),
  };
}

function rawCommit(value: unknown): RawCommit | null {
  const node = record(value, "commit");
  const parents = record(node.parents, "commit parents");
  if (number(parents.totalCount, "parent count") > 1) return null;
  const author = record(node.author, "commit author");
  const date = string(author.date, "author date");
  const lines = number(node.additions, "additions") + number(node.deletions, "deletions");
  return {
    sha: string(node.oid, "commit oid"),
    email: string(author.email, "author email"),
    month: date.slice(0, 7),
    body: string(node.message, "commit message"),
    lines,
  };
}

export async function fetchGitHubData(
  fetcher: Fetcher,
  emails: readonly string[],
): Promise<GitHubData> {
  if (!emails.length) throw new Error("GitHub sync needs at least one author email.");
  const repos: RepoMeta[] = [];
  let after: string | null = null;
  let expected = 0;
  do {
    const data = await request(fetcher, REPOSITORIES_QUERY, { after });
    const viewer = record(data.viewer, "viewer");
    const page = connection(viewer.repositories, "repositories");
    expected = page.total;
    for (const node of page.nodes) {
      const meta = repoMeta(node);
      if (meta) repos.push(meta);
    }
    if (page.hasNext && !page.cursor) throw new Error("GitHub omitted a repository page cursor.");
    after = page.hasNext ? page.cursor : null;
  } while (after !== null);
  if (repos.length > expected) throw new Error("GitHub returned more repositories than expected.");

  const commits: Record<string, RawCommit[]> = {};
  for (const repo of repos) {
    const [owner, name] = repo.name.split("/", 2);
    const rows: RawCommit[] = [];
    let cursor: string | null = null;
    do {
      const data = await request(fetcher, HISTORY_QUERY, {
        owner,
        name,
        emails: [...emails],
        after: cursor,
      });
      const repository = record(data.repository, "repository");
      const branch = record(repository.defaultBranchRef, "default branch");
      const target = record(branch.target, "branch target");
      const page = connection(target.history, "history");
      for (const item of page.nodes) {
        const raw = rawCommit(item);
        if (raw) rows.push(raw);
      }
      if (page.hasNext && !page.cursor) throw new Error("GitHub omitted a history page cursor.");
      cursor = page.hasNext ? page.cursor : null;
    } while (cursor !== null);
    commits[repo.id] = rows;
  }
  return { repos, commits };
}

export async function resolveToken(): Promise<string> {
  try {
    const result = await new Deno.Command("gh", {
      args: ["auth", "token"],
      stdout: "piped",
      stderr: "null",
    }).output();
    const token = new TextDecoder().decode(result.stdout).trim();
    if (result.success && token) return token;
  } catch { /* GITHUB_TOKEN is the supported fallback. */ }
  const fallback = Deno.env.get("GITHUB_TOKEN")?.trim();
  if (fallback) return fallback;
  throw new Error(
    "I could not find your GitHub sign-in, so please sign in with gh or set GITHUB_TOKEN, then try again.",
  );
}

export async function resolveLogin(fetcher: Fetcher): Promise<string> {
  try {
    const result = await new Deno.Command("gh", {
      args: ["api", "user", "--jq", ".login"],
      stdout: "piped",
      stderr: "null",
    }).output();
    const login = new TextDecoder().decode(result.stdout).trim();
    if (result.success && login) return login;
  } catch { /* Report a friendly sign-in error below. */ }
  try {
    const response = record(await fetcher("query Login { viewer { login } }", {}), "response");
    const data = record(response.data, "data");
    const viewer = record(data.viewer, "viewer");
    return string(viewer.login, "login");
  } catch {
    throw new Error(
      "I could not find your GitHub login. Please sign in with gh or set GITHUB_TOKEN, then try again.",
    );
  }
}

export function createGitHubFetcher(token: string): Fetcher {
  return async (query, variables) => {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { authorization: `bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    if (response.status === 401) throw new Error("401 unauthorized");
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return await response.json();
  };
}

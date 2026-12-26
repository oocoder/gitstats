import { assertEquals, assertRejects } from "@std/assert";
import {
  type Fetcher,
  fetchGitHubData,
  HISTORY_QUERY,
  REPOSITORIES_QUERY,
  request,
  requestFailure,
} from "../src/github.ts";

interface RepoNode {
  id: string;
  nameWithOwner: string;
  isArchived: boolean;
  isFork: boolean;
  defaultBranchRef: { name: string; target: { oid: string } } | null;
}

interface CommitNode {
  oid: string;
  author: { email: string; date: string };
  message: string;
  additions: number;
  deletions: number;
  committedDate: string;
  parents: { totalCount: number };
}

function repo(id: string, name: string, archived = false): RepoNode {
  return {
    id,
    nameWithOwner: name,
    isArchived: archived,
    isFork: false,
    defaultBranchRef: { name: "main", target: { oid: `${id}-head` } },
  };
}

function commit(oid: string, parents = 1): CommitNode {
  return {
    oid,
    author: { email: "you@example.com", date: "2025-03-04T12:00:00-05:00" },
    message: "Fix work\n\nCo-Authored-By: Codex (gpt-6.2 astra) <codex@example.com>",
    additions: 7,
    deletions: 2,
    committedDate: "2025-03-05T12:00:00Z",
    parents: { totalCount: parents },
  };
}

function page(
  nodes: unknown[],
  total: number,
  hasNext: boolean,
  endCursor: string | null,
): unknown {
  return { nodes, totalCount: total, pageInfo: { hasNextPage: hasNext, endCursor } };
}

Deno.test("paginates repos with both affiliation arguments and maps filtered commits", async () => {
  const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];
  const fetcher: Fetcher = (query, variables) => {
    calls.push({ query, variables });
    if (query.includes("query Repositories")) {
      const after = variables.after;
      const nodes = after === null
        ? [repo("id-a", "owner/repo-a")]
        : [repo("id-b", "org/repo-b", true)];
      return Promise.resolve({
        data: {
          viewer: { repositories: page(nodes, 2, after === null, after === null ? "next" : null) },
        },
      });
    }
    const name = variables.name;
    return Promise.resolve({
      data: {
        repository: {
          defaultBranchRef: {
            target: {
              history: page(
                name === "repo-a" ? [commit("sha-a"), commit("merge", 2)] : [commit("sha-b")],
                2,
                false,
                null,
              ),
            },
          },
        },
      },
    });
  };
  const result = await fetchGitHubData(fetcher, ["you@example.com"]);
  assertEquals(result.repos.map((r) => r.name), ["owner/repo-a", "org/repo-b"]);
  assertEquals(result.repos[1].isArchived, true);
  assertEquals(result.commits["id-a"].map((c) => c.sha), ["sha-a"]);
  assertEquals(result.commits["id-a"][0], {
    sha: "sha-a",
    email: "you@example.com",
    month: "2025-03",
    body: "Fix work\n\nCo-Authored-By: Codex (gpt-6.2 astra) <codex@example.com>",
    lines: 9,
  });
  const repoCalls = calls.filter((c) => c.query.includes("query Repositories"));
  assertEquals(repoCalls.length, 2);
  assertEquals(repoCalls[0].variables.after, null);
  assertEquals(repoCalls[1].variables.after, "next");
  assertEquals(
    repoCalls[0].query.includes("ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]"),
    true,
  );
  const history = calls.find((c) => c.query.includes("query History"));
  assertEquals(history?.variables.emails, ["you@example.com"]);
  assertEquals(HISTORY_QUERY.includes("parents { totalCount }"), true);
  assertEquals(REPOSITORIES_QUERY.includes("isArchived"), true);
});

Deno.test("401 fetch failure returns a warm authentication error", async () => {
  const fetcher: Fetcher = () => Promise.reject(new Error("401 unauthorized"));
  await assertRejects(
    () => fetchGitHubData(fetcher, ["you@example.com"]),
    Error,
    "sign in with gh or set GITHUB_TOKEN",
  );
});

Deno.test("requestFailure: one sentence each for sign-in, rate limit, timeout, offline, other", () => {
  const signIn =
    "I could not find your GitHub sign-in, so please sign in with gh or set GITHUB_TOKEN, then try again.";
  assertEquals(requestFailure(new Error("401 unauthorized")), signIn);
  assertEquals(
    requestFailure(new Error("403 rate limit")),
    "GitHub's rate limit was reached, so wait about an hour and try again.",
  );
  assertEquals(
    requestFailure(new DOMException("The operation was aborted due to timeout", "TimeoutError")),
    "GitHub did not answer within 30 seconds. Try again.",
  );
  assertEquals(
    requestFailure(new TypeError("NetworkError: Failed to fetch")),
    "Could not reach api.github.com. Check your connection and try again.",
  );
  assertEquals(
    requestFailure(new Error("502 Bad Gateway")),
    "GitHub request failed: 502 Bad Gateway",
  );
});

Deno.test("request: GraphQL errors become a plain sentence, never raw JSON", async () => {
  const fetcher: Fetcher = () =>
    Promise.resolve({
      errors: [{ message: "Something went wrong while executing your query." }, {
        message: "other",
      }],
    });
  const error = await request(fetcher, "query { viewer { login } }", {}).catch((e: Error) =>
    e.message
  );
  assertEquals(
    error,
    "GitHub request failed: Something went wrong while executing your query. (1 more error)",
  );
  const data = await request(
    () => Promise.resolve({ data: { viewer: { login: "me" } } }),
    "query { viewer { login } }",
    {},
  );
  assertEquals(data, { viewer: { login: "me" } });
});

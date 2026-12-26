import { assertEquals, assertStringIncludes } from "@std/assert";
import type { Fetcher } from "../src/github.ts";
import { syncRemote } from "../src/sync.ts";

const email = "me@example.test";
function repo(id: string, name = "me/project", head = "h1"): unknown {
  return {
    id,
    nameWithOwner: name,
    isArchived: false,
    isFork: false,
    defaultBranchRef: { name: "main", target: { oid: head } },
  };
}
function commit(sha: string): unknown {
  return {
    oid: sha,
    author: { email, date: "2026-01-02T00:00:00Z" },
    message: "work",
    additions: 2,
    deletions: 1,
    parents: { totalCount: 1 },
  };
}
function listing(nodes: unknown[]): unknown {
  return {
    data: {
      viewer: {
        repositories: {
          nodes,
          totalCount: nodes.length,
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    },
  };
}
function history(
  nodes: unknown[],
  count: number,
  next = false,
  cursor: string | null = null,
): unknown {
  return {
    data: {
      repository: {
        defaultBranchRef: {
          target: {
            history: {
              nodes,
              totalCount: count,
              pageInfo: { hasNextPage: next, endCursor: cursor },
            },
          },
        },
      },
    },
  };
}
async function setup(): Promise<{ path: string; close: () => Promise<void> }> {
  const dir = await Deno.makeTempDir({ prefix: "gitstats-sync-" });
  return { path: `${dir}/cache.json`, close: () => Deno.remove(dir, { recursive: true }) };
}
const opts = { emails: [email], authorRe: new RegExp(email, "i") };

Deno.test("first sync writes commits; unchanged head skips history calls", async () => {
  const t = await setup();
  try {
    let histories = 0;
    const f: Fetcher = (q) =>
      Promise.resolve(
        q.includes("query Repositories")
          ? listing([repo("id")])
          : (histories++, history([commit("a")], 1)),
      );
    const first = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(first.rows.length, 1);
    assertEquals(histories, 1);
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(histories, 1);
  } finally {
    await t.close();
  }
});

Deno.test("fast forward stops on the first all cached page", async () => {
  const t = await setup();
  try {
    let head = "h1", calls = 0;
    let initial = true;
    const f: Fetcher = (q, v) => {
      if (q.includes("query Repositories")) {
        return Promise.resolve(listing([repo("id", "me/project", head)]));
      }
      calls++;
      if (initial) return Promise.resolve(history([commit("old")], 1));
      return Promise.resolve(
        v.after === null
          ? history([commit("new"), commit("mid")], 3, true, "next")
          : history([commit("old")], 3),
      );
    };
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    initial = false;
    head = "h2";
    calls = 0;
    const result = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(calls, 2);
    assertEquals(result.receipt.added, 2);
    // The cached tail survives the fast forward, not just the new commits.
    assertEquals(result.rows.map((r) => r.sha).sort(), ["mid", "new", "old"]);
  } finally {
    await t.close();
  }
});

Deno.test("force push replaces history instead of appending", async () => {
  const t = await setup();
  try {
    let head = "h1";
    let rewritten = false;
    const f: Fetcher = (q) =>
      Promise.resolve(
        q.includes("query Repositories")
          ? listing([repo("id", "me/project", head)])
          : Promise.resolve(
            rewritten ? history([commit("x"), commit("y")], 2) : history(
              [commit("a"), commit("b"), commit("c")],
              3,
            ),
          ),
      );
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    rewritten = true;
    head = "h2";
    const result = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    // No page is cached, so the walk exhausts and replaces: ghosts are gone.
    assertEquals(result.rows.map((r) => r.sha).sort(), ["x", "y"]);
  } finally {
    await t.close();
  }
});

Deno.test("a shrunk history above the stop triggers a full rewalk", async () => {
  const t = await setup();
  try {
    let head = "h1";
    let walks = 0;
    let shrunk = false;
    const f: Fetcher = (q) =>
      Promise.resolve(
        q.includes("query Repositories")
          ? listing([repo("id", "me/project", head)])
          : (walks++,
            Promise.resolve(
              shrunk ? history([commit("c")], 1) : history(
                [commit("a"), commit("b"), commit("c")],
                3,
              ),
            )),
      );
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    shrunk = true;
    head = "h2";
    walks = 0;
    const result = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    // First walk stops on the all cached page, sees the shrunken count, walks again.
    assertEquals(walks, 2);
    assertEquals(result.rows.map((r) => r.sha), ["c"]);
  } finally {
    await t.close();
  }
});

Deno.test("a merge only head change keeps the cache intact", async () => {
  const t = await setup();
  try {
    let head = "h1";
    const f: Fetcher = (q) =>
      Promise.resolve(
        q.includes("query Repositories")
          ? listing([repo("id", "me/project", head)])
          : Promise.resolve(history([commit("c")], 1)),
      );
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    head = "h2";
    const result = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(result.rows.map((r) => r.sha), ["c"]);
    assertEquals(result.receipt.added, 0);
    const saved = await Deno.readTextFile(t.path);
    assertEquals(saved.includes('"h2"'), true);
  } finally {
    await t.close();
  }
});

Deno.test("a commit shared by two repos counts once", async () => {
  const t = await setup();
  try {
    const f: Fetcher = (q, v) =>
      Promise.resolve(
        q.includes("query Repositories")
          ? listing([repo("r1", "me/first"), repo("r2", "me/second")])
          : Promise.resolve(
            history([commit("shared"), commit(v.name === "first" ? "x" : "y")], 2),
          ),
      );
    const result = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(result.rows.map((r) => r.sha).sort(), ["shared", "x", "y"]);
    assertEquals(Object.keys(result.per).length, 2);
  } finally {
    await t.close();
  }
});

Deno.test("renamed repository keeps cache identity and removed listing drops it", async () => {
  const t = await setup();
  try {
    let name = "me/old", include = true, calls = 0;
    const f: Fetcher = (q) =>
      q.includes("query Repositories")
        ? Promise.resolve(listing(include ? [repo("stable", name)] : []))
        : (calls++, Promise.resolve(history([commit("a")], 1)));
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    name = "me/new";
    const renamed = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(renamed.repos[0].name, name);
    assertEquals(calls, 1);
    include = false;
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    const text = await Deno.readTextFile(t.path);
    assertEquals(text.includes("stable"), false);
  } finally {
    await t.close();
  }
});

Deno.test("502 keeps cache and returns a shortfall; a later run succeeds", async () => {
  const t = await setup();
  try {
    let fail = false;
    const f: Fetcher = (q) => {
      if (q.includes("query Repositories")) {
        return Promise.resolve(listing([repo("id", "me/project", fail ? "h2" : "h1")]));
      }
      if (fail) return Promise.reject(new Error("502 server error"));
      return Promise.resolve(history([commit("a")], 1));
    };
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    fail = true;
    const partial = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(partial.rows.length, 1);
    assertEquals(partial.failed, ["me/project"]);
    assertStringIncludes(partial.receipt.shortfall ?? "", "1 repository could not be read");
    assertStringIncludes(partial.lastError ?? "", "GitHub request failed: 502");
    fail = false;
    const done = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(done.rows.length, 1);
  } finally {
    await t.close();
  }
});

Deno.test("rate limit is reported without losing cache; version mismatch reloads empty", async () => {
  const t = await setup();
  try {
    let limited = false;
    const f: Fetcher = (q) => {
      if (q.includes("query Repositories")) {
        return Promise.resolve(listing([repo("id", "me/project", limited ? "h2" : "h1")]));
      }
      if (limited) return Promise.reject(new Error("429 rate limit"));
      return Promise.resolve(history([commit("a")], 1));
    };
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    limited = true;
    const partial = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(partial.rows.length, 1);
    assertEquals(partial.failed, ["me/project"]);
    const data = JSON.parse(await Deno.readTextFile(t.path)) as { version: number };
    data.version = 99;
    await Deno.writeTextFile(t.path, JSON.stringify(data));
    limited = false;
    const calls: string[] = [];
    const fresh: Fetcher = (q) => {
      calls.push(q);
      return Promise.resolve(q.includes("query Repositories") ? listing([]) : history([], 0));
    };
    await syncRemote(fresh, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(calls.filter((q) => q.includes("query History")).length, 0);
  } finally {
    await t.close();
  }
});

Deno.test("atomic cache write leaves no temporary files", async () => {
  const t = await setup();
  try {
    const f: Fetcher = (q) =>
      Promise.resolve(q.includes("query Repositories") ? listing([]) : history([], 0));
    await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(
      (await Array.fromAsync(Deno.readDir(t.path.slice(0, t.path.lastIndexOf("/")))).then((x) =>
        x.map((e) => e.name)
      )).some((n) => n.endsWith(".tmp")),
      false,
    );
  } finally {
    await t.close();
  }
});

Deno.test("three repo failures in a row stop the requests; the rest count as failed", async () => {
  const t = await setup();
  try {
    let calls = 0;
    const f: Fetcher = (q) => {
      if (q.includes("query Repositories")) {
        return Promise.resolve(
          listing([
            repo("r1", "me/a"),
            repo("r2", "me/b"),
            repo("r3", "me/c"),
            repo("r4", "me/d"),
            repo("r5", "me/e"),
          ]),
        );
      }
      calls++;
      return Promise.reject(new Error("429 rate limit"));
    };
    const result = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(calls, 3);
    assertEquals(result.failed, ["me/a", "me/b", "me/c", "me/d", "me/e"]);
    assertEquals(result.rows, []);
    // The reason is the plain sentence, not GitHub's raw words.
    assertEquals(
      result.lastError,
      "GitHub's rate limit was reached, so wait about an hour and try again.",
    );
    assertStringIncludes(result.receipt.shortfall ?? "", "5 repositories could not be read");
  } finally {
    await t.close();
  }
});

Deno.test("a success between failures resets the count of three", async () => {
  const t = await setup();
  try {
    let calls = 0;
    const names = ["a", "b", "c", "d", "e", "f", "g"];
    const f: Fetcher = (q, v) => {
      if (q.includes("query Repositories")) {
        return Promise.resolve(listing(names.map((n) => repo(`r-${n}`, `me/${n}`))));
      }
      calls++;
      // b succeeds; a, c, d, e fail in a row; f and g are never asked.
      return v.name === "b"
        ? Promise.resolve(history([commit("b")], 1))
        : Promise.reject(new Error("502 server error"));
    };
    const result = await syncRemote(f, t.path, "me", opts.emails, opts.authorRe);
    assertEquals(calls, 5);
    assertEquals(result.failed, ["me/a", "me/c", "me/d", "me/e", "me/f", "me/g"]);
    assertEquals(result.rows.map((r) => r.sha), ["b"]);
  } finally {
    await t.close();
  }
});

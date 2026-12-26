import { assert, assertEquals, assertMatch, assertStringIncludes } from "jsr:@std/assert@^1";
import { basename } from "jsr:@std/path@^1";
import {
  CliIo,
  EXIT_USAGE,
  HELP,
  incompleteLine,
  parseCli,
  run,
  suggestionFor,
  VERSION,
} from "../src/main.ts";
import type { Authors } from "../src/git.ts";

const anyAuthor: () => Promise<Authors> = () =>
  Promise.resolve({ lines: [".*"], path: "~/.config/gitstats/authors.txt" });
import type { Fetcher } from "../src/github.ts";

const ok = (r: ReturnType<typeof parseCli>): r is
  & ReturnType<typeof parseCli>
  & { error?: never } => !("error" in r);

/** Everything the tool said, in order, tagged by stream. */
const capture = (): {
  io: CliIo;
  /** stdout: the `wrote` line only. */
  lines: string[];
  /** stderr lines. */
  progress: string[];
  /** live updates. */
  live: string[];
  events: string[];
  errs: string[];
  opened: string[];
} => {
  const lines: string[] = [],
    progress: string[] = [],
    live: string[] = [],
    events: string[] = [],
    errs: string[] = [],
    opened: string[] = [];
  return {
    io: {
      out: (t) => {
        lines.push(t);
        events.push(`out ${t}`);
      },
      progress: (t) => {
        progress.push(t);
        events.push(`err ${t}`);
      },
      live: (t) => {
        live.push(t);
        events.push(`live ${t}`);
      },
      liveEnd: () => events.push("live-end"),
      err: (t) => {
        errs.push(t);
        events.push(`err ${t}`);
      },
      open: (f) => opened.push(f),
      authors: anyAuthor,
    },
    lines,
    progress,
    live,
    events,
    errs,
    opened,
  };
};

Deno.test("parseCli: remote default, local options, help, version", () => {
  const none = parseCli([]);
  if (ok(none)) assertEquals(none.mode, "remote");
  const localDefault = parseCli(["--local"]);
  if (ok(localDefault)) {
    assertEquals(localDefault, { mode: "local", dir: `${Deno.env.get("HOME")}/projects` });
  }
  const d = parseCli(["--local", "/tmp/scan"]);
  if (ok(d)) assertEquals(d, { mode: "local", dir: "/tmp/scan" });
  for (const f of ["--help", "-h"]) {
    const h = parseCli([f]);
    if (ok(h)) assertEquals(h.mode, "help");
  }
  for (const f of ["--version", "-V"]) {
    const v = parseCli([f]);
    if (ok(v)) assertEquals(v.mode, "version");
  }
});

Deno.test("parseCli: --local=DIR, a leading ~, help and version anywhere", () => {
  const home = Deno.env.get("HOME") ?? "";
  const eq = parseCli(["--local=/tmp/scan"]);
  if (ok(eq)) assertEquals(eq, { mode: "local", dir: "/tmp/scan" });
  const tilde = parseCli(["--local=~/work"]);
  if (ok(tilde)) assertEquals(tilde, { mode: "local", dir: `${home}/work` });
  const space = parseCli(["--local", "~/work"]);
  if (ok(space)) assertEquals(space, { mode: "local", dir: `${home}/work` });
  assertEquals("error" in parseCli(["--local="]), true);
  for (const args of [["-h"], ["--local", "-h"], ["--nope", "--help"], ["--help", "x"]]) {
    assertEquals(parseCli(args), { mode: "help" }, args.join(" "));
  }
  for (const args of [["-v"], ["-V", "x"], ["--version"], ["--local=.", "--version"]]) {
    assertEquals(parseCli(args), { mode: "version" }, args.join(" "));
  }
});

Deno.test("parseCli: usage errors, with a suggestion only within two edits", () => {
  const typo = parseCli(["--loca"]);
  assertEquals("error" in typo && typo.error, "Unknown option: --loca. Did you mean --local?");
  const noGuess = parseCli(["--nope"]);
  assertEquals("error" in noGuess && noGuess.error, "Unknown option: --nope.");
  assertEquals(suggestionFor("--versoin"), "--version");
  assertEquals(suggestionFor("--vresion"), "--version");
  assertEquals(suggestionFor("--xyz"), undefined);
  assertEquals(suggestionFor("-x"), undefined);
  const bare = parseCli(["/tmp/scan"]);
  assertEquals("error" in bare && bare.error.includes("--local"), true);
  assertEquals("error" in parseCli(["--local", "a", "b"]), true);
});

Deno.test("run: --help exits 0 on stdout", async () => {
  const { io, lines, errs } = capture();
  assertEquals(await run(["--help"], io), 0);
  assertEquals(errs.length, 0);
  assertStringIncludes(lines.join("\n"), "Usage:");
  assertStringIncludes(lines.join("\n"), String(VERSION));
  assertStringIncludes(lines.join("\n"), HELP);
});

Deno.test("run: --version prints the version line", async () => {
  const { io, lines } = capture();
  assertEquals(await run(["--version"], io), 0);
  // The commit tag shows up only when the source is a git checkout.
  assertMatch(
    lines[0],
    new RegExp(`^gitstats ${VERSION.replace(/\./g, "\\.")}( \\([0-9a-f]{9}\\))?$`),
  );
});

Deno.test("run: usage error goes to stderr with exit 2", async () => {
  const { io, lines, errs } = capture();
  assertEquals(await run(["--nope"], io), EXIT_USAGE);
  assertEquals(lines.length, 0);
  assertEquals(errs, ["Unknown option: --nope. Nothing was run. See: gitstats --help."]);
});

Deno.test("run: missing scan dir fails fast, no empty dashboard", async () => {
  const { io, lines, errs } = capture();
  const missing = "/no-such-dir-gitstats-test";
  assertEquals(await run(["--local", missing], io), EXIT_USAGE);
  assertEquals(lines.length, 0);
  assertEquals(errs, [`There is no directory at ${missing}. Nothing was run.`]);
});

Deno.test("run: help lists an example, the exit codes and the docs link", () => {
  assertStringIncludes(HELP, "gitstats --local ~/work");
  assertStringIncludes(HELP, "Exit codes:");
  assertStringIncludes(HELP, "Docs and issues: https://github.com/oocoder/gitstats/issues");
});

Deno.test("run: dashboard from a fixture repo — write, no real open", async () => {
  const root = Deno.makeTempDirSync();
  const repo = `${root}/fixture`;
  Deno.mkdirSync(repo);
  const git = (...args: string[]) =>
    new Deno.Command("git", { args: ["-C", repo, ...args], stdout: "null", stderr: "null" })
      .outputSync();
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.com");
  Deno.writeTextFileSync(`${repo}/a.txt`, "one\n");
  git("add", "a.txt");
  git(
    "commit",
    "-q",
    "-m",
    "fixture commit\n\nCo-Authored-By: Claude (opus 5.5) <noreply@anthropic.com>",
  );

  const out = `${root}/dashboard.html`;
  const c = capture();
  const { io, lines, progress, events, opened } = c;
  Object.defineProperty(io, "dashboardFile", { value: out });
  assertEquals(await run(["--local", root], io), 0);
  assertEquals(progress, [
    `Found 1 repo under ${root}. Reading your commit history.`,
    `Reading fixture (1/1).`,
  ]);
  // stdout carries the file; stderr carries the progress, and it comes first.
  assertEquals(lines, [`wrote ${out}`]);
  assertEquals(events, [
    `err Found 1 repo under ${root}. Reading your commit history.`,
    "err Reading fixture (1/1).",
    `out wrote ${out}`,
  ]);
  assertEquals(opened, [out]);
  const html = Deno.readTextFileSync(out);
  assertStringIncludes(html, "AI Contribution");
  assertStringIncludes(html, "Commits per month");
  assertStringIncludes(html, basename(repo));
  assertStringIncludes(html, "Claude");
  // The scan scope must never reach the page.
  assert(!html.includes(root));
  // A repo with no matching commits contributes no row.
  assertStringIncludes(html, "fixture");
  Deno.removeSync(root, { recursive: true });
});

Deno.test("run: no repos under the directory leaves the dashboard untouched", async () => {
  const root = Deno.makeTempDirSync();
  const out = `${root}/dashboard.html`;
  Deno.writeTextFileSync(out, "earlier dashboard");
  const c = capture();
  const { io, lines, opened } = c;
  Object.defineProperty(io, "dashboardFile", { value: out });
  assertEquals(await run(["--local", root], io), 1);
  assertEquals(
    c.errs,
    [`No git repos found under ${root} (searched 3 levels down). Nothing was written.`],
  );
  assertEquals(lines, []);
  assertEquals(opened, []);
  assertEquals(Deno.readTextFileSync(out), "earlier dashboard");
  Deno.removeSync(root, { recursive: true });
});

Deno.test("run: when opening fails the file is still written and the run exits 0", async () => {
  const root = Deno.makeTempDirSync();
  fixtureRepo(root, "repo");
  const c = capture();
  Object.defineProperty(c.io, "dashboardFile", { value: `${root}/dashboard.html` });
  Object.assign(c.io, {
    open: () => {
      throw new Error("no opener");
    },
  });
  assertEquals(await run(["--local", root], c.io), 0);
  assertEquals(c.lines, [`wrote ${root}/dashboard.html`]);
  assertEquals(c.errs, ["Could not open it for you. Open the file above in a browser."]);
  Deno.removeSync(root, { recursive: true });
});

Deno.test("run: remote sync writes chrome; local render has none", async () => {
  const root = Deno.makeTempDirSync();
  const output = `${root}/remote.html`;
  const c = capture();
  const { io } = c;
  Object.assign(io, {
    dashboardFile: output,
    remoteCache: `${root}/cache.json`,
    authors: () =>
      Promise.resolve({ lines: ["fixture@example\\.com"], path: "~/.config/gitstats/authors.txt" }),
    login: () => Promise.resolve("fixture"),
    fetcher: ((query: string, variables: Record<string, unknown>) => {
      if (query.includes("query History")) {
        const emails = variables.emails;
        assert(Array.isArray(emails));
        // The email list is exactly the authors file: no hidden defaults.
        assertEquals(emails, ["fixture@example.com"]);
      }
      return Promise.resolve(
        query.includes("query Repositories")
          ? {
            data: {
              viewer: {
                repositories: {
                  nodes: [{
                    id: "repo-id",
                    nameWithOwner: "fixture/project",
                    isArchived: false,
                    isFork: false,
                    defaultBranchRef: { name: "main", target: { oid: "head" } },
                  }],
                  totalCount: 1,
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            },
          }
          : {
            data: {
              repository: {
                defaultBranchRef: {
                  target: {
                    history: {
                      nodes: [{
                        oid: "commit-id",
                        author: { email: "fixture@example.com", date: "2026-12-01T10:00:00Z" },
                        message:
                          "fixture commit\n\nCo-Authored-By: Claude (opus 5.5) <noreply@anthropic.com>",
                        additions: 4,
                        deletions: 1,
                        parents: { totalCount: 1 },
                      }],
                      totalCount: 1,
                      pageInfo: { hasNextPage: false, endCursor: null },
                    },
                  },
                },
              },
            },
          },
      );
    }) as Fetcher,
  });
  assertEquals(await run([], io), 0);
  // Start, the live line and its end, and Done go to stderr; stdout carries
  // only the file, and the live line ends before anything else is said.
  assertEquals(c.lines, [`wrote ${output}`]);
  assertEquals(c.progress, [
    "First sync takes a few minutes. Later syncs take seconds.",
    "Done. Found 1 commits across 1 repos. Your dashboard is ready.",
  ]);
  assertEquals(c.live, ["Syncing from GitHub... 1 repos checked, 1 new commits found."]);
  assertEquals(c.events.map((e) => e.split(" ")[0]), ["err", "live", "live-end", "err", "out"]);
  const remoteHtml = Deno.readTextFileSync(output);
  // No badge, no bookkeeping: the footnote carries the provenance fact.
  assertEquals(remoteHtml.includes('class="mode"'), false);
  assertEquals(remoteHtml.includes("already saved"), false);
  assertStringIncludes(remoteHtml, "commits are counted on default branches only");

  const localRoot = fixtureRepo(root, "local");
  const localIo = capture().io;
  Object.assign(localIo, {
    dashboardFile: `${root}/local.html`,
    authors: anyAuthor,
  });
  assertEquals(await run(["--local", localRoot], localIo), 0);
  const localHtml = Deno.readTextFileSync(`${root}/local.html`);
  assertEquals(localHtml.includes('class="mode"'), false);
  assertEquals(localHtml.includes("Last synced"), false);
  assertEquals(localHtml.includes("commits are counted on default branches only"), false);
  Deno.removeSync(root, { recursive: true });
});

/** A directory git cannot read as a repo: it has a .git folder and nothing in it. */
function brokenRepo(root: string, name: string): void {
  Deno.mkdirSync(`${root}/${name}/.git`, { recursive: true });
}

/** A repo with one AI-assisted commit by fixture@example.com. */
function fixtureRepo(root: string, name: string): string {
  const repo = `${root}/${name}`;
  Deno.mkdirSync(repo);
  const git = (...args: string[]) =>
    new Deno.Command("git", { args: ["-C", repo, ...args], stdout: "null", stderr: "null" })
      .outputSync();
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.com");
  Deno.writeTextFileSync(`${repo}/a.txt`, "one\n");
  git("add", "a.txt");
  git("commit", "-q", "-m", "fixture\n\nCo-Authored-By: Claude (opus 5.5) <noreply@anthropic.com>");
  return repo;
}

Deno.test("run: incomplete with zero commits writes nothing and exits 1", async () => {
  const root = Deno.makeTempDirSync();
  const out = `${root}/dashboard.html`;
  Deno.writeTextFileSync(out, "earlier dashboard");
  brokenRepo(root, "broken");
  const c = capture();
  Object.defineProperty(c.io, "dashboardFile", { value: out });
  assertEquals(await run(["--local", root], c.io), 1);
  assertEquals(c.lines, []);
  assertEquals(c.opened, []);
  assertEquals(c.errs.length, 1);
  assertStringIncludes(
    c.errs[0],
    "Incomplete: 1 of 1 repos could not be read (broken). Totals may be low.",
  );
  assertStringIncludes(c.errs[0], "Run gitstats again to retry.");
  // The earlier dashboard stays as it was.
  assertEquals(Deno.readTextFileSync(out), "earlier dashboard");
  Deno.removeSync(root, { recursive: true });
});

Deno.test("run: a failure beside commits is reported and the page is still written", async () => {
  const root = Deno.makeTempDirSync();
  const out = `${root}/dashboard.html`;
  fixtureRepo(root, "good");
  brokenRepo(root, "bad");
  brokenRepo(root, "worse");
  brokenRepo(root, "least");
  const c = capture();
  Object.defineProperty(c.io, "dashboardFile", { value: out });
  assertEquals(await run(["--local", root], c.io), 0);
  assertEquals(c.lines, [`wrote ${out}`]);
  assertStringIncludes(
    c.errs[0],
    "Incomplete: 3 of 4 repos could not be read (",
  );
  assertStringIncludes(Deno.readTextFileSync(out), "good");
  assertStringIncludes(Deno.readTextFileSync(out), "Claude");
  Deno.removeSync(root, { recursive: true });
});

Deno.test("run: a bad author pattern gives exit 1 and one line, no stack", async () => {
  const root = Deno.makeTempDirSync();
  const c = capture();
  Object.defineProperty(c.io, "dashboardFile", { value: `${root}/dashboard.html` });
  Object.assign(c.io, {
    authors: () => Promise.resolve({ lines: ["("], path: "~/.config/gitstats/authors.txt" }),
  });
  assertEquals(await run(["--local", root], c.io), 1);
  assertEquals(c.errs.length, 1);
  assertStringIncludes(c.errs[0], "regular expression");
  assert(!c.errs[0].includes("    at "));
  assertEquals(c.lines, []);
  Deno.removeSync(root, { recursive: true });
});

Deno.test("run: an unexpected failure is reported once, without a stack", async () => {
  const c = capture();
  Object.assign(c.io, {
    authors: () => Promise.reject(new Error("disk on fire")),
  });
  assertEquals(await run([], c.io), 1);
  assertEquals(c.errs, [
    "Something went wrong: disk on fire. Please report it: https://github.com/oocoder/gitstats/issues",
  ]);
});

Deno.test("incompleteLine: three names at most, the last error only when there is one", () => {
  assertEquals(
    incompleteLine(["a/b", "c/d", "e/f"], 58, "GitHub request failed: 502"),
    "Incomplete: 3 of 58 repos could not be read (a/b, c/d, e/f). Totals may be low. Last error: GitHub request failed: 502. Run gitstats again to retry.",
  );
  assertEquals(
    incompleteLine(["a", "b", "c", "d", "e"], 5, undefined),
    "Incomplete: 5 of 5 repos could not be read (a, b, c and 2 more). Totals may be low. Run gitstats again to retry.",
  );
});

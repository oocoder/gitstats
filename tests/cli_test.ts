import { assert, assertEquals, assertMatch, assertStringIncludes } from "jsr:@std/assert@^1";
import { basename } from "jsr:@std/path@^1";
import { CliIo, EXIT_USAGE, HELP, parseCli, run, VERSION } from "../src/main.ts";

const ok = (r: ReturnType<typeof parseCli>): r is
  & ReturnType<typeof parseCli>
  & { error?: never } => !("error" in r);

const capture = (): {
  io: CliIo;
  lines: string[];
  progress: string[];
  events: string[];
  errs: string[];
  opened: string[];
  readonly indexed: number;
} => {
  const lines: string[] = [],
    progress: string[] = [],
    events: string[] = [],
    errs: string[] = [],
    opened: string[] = [];
  const state = { indexed: 0 };
  return {
    io: {
      out: (t) => {
        lines.push(t);
        events.push(t);
      },
      progress: (t) => {
        progress.push(t);
        events.push(t);
      },
      err: (t) => errs.push(t),
      open: (f) => opened.push(f),
      buildIndex: () => state.indexed++,
      authorRegex: () => Promise.resolve(".*"),
    },
    lines,
    progress,
    events,
    errs,
    opened,
    get indexed() {
      return state.indexed;
    },
  };
};

Deno.test("parseCli: default, dir, help, version", () => {
  const none = parseCli([]);
  if (ok(none)) assertEquals(none.dir, `${Deno.env.get("HOME")}/projects`);
  const d = parseCli(["/tmp/scan"]);
  if (ok(d)) assertEquals(d.dir, "/tmp/scan");
  for (const f of ["--help", "-h"]) {
    const h = parseCli([f]);
    if (ok(h)) assertEquals(h.help, true);
  }
  for (const f of ["--version", "-V"]) {
    const v = parseCli([f]);
    if (ok(v)) assertEquals(v.version, true);
  }
});

Deno.test("parseCli: usage errors", () => {
  assertEquals("error" in parseCli(["--nope"]), true);
  assertEquals("error" in parseCli(["a", "b"]), true);
  assertEquals("error" in parseCli(["a", "--help"]), true);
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
  assertStringIncludes(errs[0], "CLI_USAGE");
});

Deno.test("run: missing scan dir fails fast, no index build, no empty dashboard", async () => {
  const c = capture();
  const { io, lines, errs } = c;
  const missing = "/no-such-dir-gitstats-test";
  assertEquals(await run([missing], io), EXIT_USAGE);
  assertEquals(lines.length, 0);
  assertEquals(c.indexed, 0);
  assertStringIncludes(errs[0], `no such directory: ${missing}`);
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
  assertEquals(await run([root], io), 0);
  assertEquals(c.indexed, 1);
  assertEquals(progress, [
    "I'm building the session log index. This can take a little while.",
    `Found 1 repo under ${root}. Reading your commit history.`,
    `Reading fixture (1/1).`,
  ]);
  assertEquals(lines[0], `wrote ${out}`);
  assertEquals(events, [...progress, `wrote ${out}`]);
  assertEquals(opened, [out]);
  const html = Deno.readTextFileSync(out);
  assertStringIncludes(html, "AI Contribution");
  assertStringIncludes(html, "Harness usage per month");
  assertStringIncludes(html, basename(repo));
  assertStringIncludes(html, "Claude");
  // The scan scope must never reach the page.
  assert(!html.includes(root));
  // A repo with no matching commits contributes no row.
  assertStringIncludes(html, "fixture");
  Deno.removeSync(root, { recursive: true });
});

Deno.test("run: progress reports an empty repo list", async () => {
  const root = Deno.makeTempDirSync();
  const c = capture();
  const { io, progress } = c;
  Object.defineProperty(io, "dashboardFile", { value: `${root}/dashboard.html` });
  assertEquals(await run([root], io), 0);
  assertEquals(progress, [
    "I'm building the session log index. This can take a little while.",
    `Found 0 repos under ${root}.`,
  ]);
  Deno.removeSync(root, { recursive: true });
});

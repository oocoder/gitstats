import { assertEquals, assertStringIncludes } from "jsr:@std/assert@^1";
import { CliArgs, CliIo, EXIT_USAGE, parseCli, run, VERSION } from "../src/main.ts";

const ok = (r: ReturnType<typeof parseCli>): r is CliArgs => !("error" in r);

const capture = (): { io: CliIo; lines: string[]; errs: string[] } => {
  const lines: string[] = [], errs: string[] = [];
  return { io: { out: (t) => lines.push(t), err: (t) => errs.push(t) }, lines, errs };
};

Deno.test("parseCli: flags and paths", () => {
  const parsed = parseCli(["--json", "--per-repo", "--since", "2026-01-01", "/a", "/b"]);
  assertEquals(parsed, {
    paths: ["/a", "/b"],
    scan: undefined,
    json: true,
    perRepo: true,
    since: "2026-01-01",
    author: undefined,
    html: undefined,
    buildIndex: false,
    help: false,
    version: false,
  });
});

Deno.test("parseCli: aliases and unknown flags", () => {
  const h = parseCli(["-h"]);
  assertEquals(ok(h) && h.help, true);
  const v = parseCli(["-V"]);
  assertEquals(ok(v) && v.version, true);
  const s = parseCli(["--scan", "~/projects"]);
  assertEquals(ok(s) && s.scan, "~/projects");
  assertEquals("error" in parseCli(["--nope"]), true);
});

Deno.test("run: --help exits 0 with usage, no stderr", async () => {
  const { io, lines, errs } = capture();
  assertEquals(await run(["--help"], io), 0);
  assertEquals(errs.length, 0);
  assertStringIncludes(lines.join("\n"), "Usage:");
});

Deno.test("run: --version prints the version line", async () => {
  const { io, lines } = capture();
  assertEquals(await run(["--version"], io), 0);
  assertEquals(lines[0], `git-ai-stats ${VERSION} (deno)`);
});

Deno.test("run: usage error goes to stderr with exit 2", async () => {
  const { io, lines, errs } = capture();
  assertEquals(await run(["--nope"], io), EXIT_USAGE);
  assertEquals(lines.length, 0);
  assertStringIncludes(errs[0], "CLI_USAGE");
});

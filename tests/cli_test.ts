import { assertEquals, assertStringIncludes } from "jsr:@std/assert@^1";
import { CliIo, EXIT_USAGE, HELP, parseCli, run, VERSION } from "../src/main.ts";

const capture = (): {
  io: CliIo;
  lines: string[];
  errs: string[];
  opened: string[];
  indexed: number;
} => {
  const lines: string[] = [], errs: string[] = [], opened: string[] = [];
  let indexed = 0;
  return {
    io: {
      out: (t) => lines.push(t),
      err: (t) => errs.push(t),
      open: (f) => opened.push(f),
      buildIndex: () => indexed++,
    },
    lines,
    errs,
    opened,
    get indexed() {
      return indexed;
    },
  };
};

Deno.test("parseCli: ai flags and paths", () => {
  assertEquals(parseCli(["ai", "--json", "--per-repo", "--since", "2026-01-01", "/a", "/b"]), {
    command: "report",
    paths: ["/a", "/b"],
    scan: undefined,
    json: true,
    perRepo: true,
    since: "2026-01-01",
    author: undefined,
    html: undefined,
    help: false,
    version: false,
  });
  assertEquals(parseCli(["ai", "--author", "Alex", "--html", "out.html", "--scan", "/tmp"]), {
    command: "report",
    paths: [],
    scan: "/tmp",
    json: false,
    perRepo: false,
    since: undefined,
    author: "Alex",
    html: "out.html",
    help: false,
    version: false,
  });
});

Deno.test("parseCli: aliases, scan and unknown flags", () => {
  assertEquals("error" in parseCli(["ai", "-h"]), false);
  assertEquals("error" in parseCli(["ai", "-V"]), false);
  assertEquals("error" in parseCli(["ai", "--scan", "~/projects"]), false);
  assertEquals("error" in parseCli(["ai", "--nope"]), true);
});

Deno.test("run: bare command and help print overview", async () => {
  for (const argv of [[], ["--help"], ["-h"]]) {
    const { io, lines, errs } = capture();
    assertEquals(await run(argv, io), 0);
    assertEquals(lines[0], HELP.overview);
    assertEquals(errs.length, 0);
  }
});

Deno.test("run: ai help and version lines", async () => {
  const help = capture();
  assertEquals(await run(["ai", "--help"], help.io), 0);
  assertEquals(help.lines[0], HELP.ai);
  const version = capture();
  assertEquals(await run(["--version"], version.io), 0);
  assertEquals(version.lines[0], `gitstats ${VERSION} (deno)`);
});

Deno.test("run: dashboard wires index, output, and injected opener", async () => {
  const captured = capture();
  const { io, lines, opened } = captured;
  const dir = await Deno.makeTempDir();
  io.dashboardFile = `${dir}/dashboard.html`;
  const result = await run(["ai", "dashboard", "."], io);
  assertEquals(result, 0);
  assertEquals(captured.indexed, 1);
  assertEquals(opened.length, 1);
  assertEquals(lines.length, 1);
  assertStringIncludes(lines[0], "wrote ");
  await Deno.remove(dir, { recursive: true });
});

Deno.test("run: index builds the session index", async () => {
  const captured = capture();
  const { io, lines, opened } = captured;
  assertEquals(await run(["ai", "index"], io), 0);
  assertEquals(captured.indexed, 1);
  assertEquals(lines.length, 0);
  assertEquals(opened.length, 0);
});

Deno.test("run: unknown command has CLI_USAGE and exit 2", async () => {
  const { io, lines, errs } = capture();
  assertEquals(await run(["nope"], io), EXIT_USAGE);
  assertEquals(lines.length, 0);
  assertStringIncludes(errs[0], "CLI_USAGE");
  assertStringIncludes(errs[0], "Nothing was run. See: gitstats --help");
});

Deno.test("run: unknown flag has CLI_USAGE and exit 2", async () => {
  const { io, errs } = capture();
  assertEquals(await run(["ai", "--nope"], io), EXIT_USAGE);
  assertStringIncludes(errs[0], "CLI_USAGE");
});

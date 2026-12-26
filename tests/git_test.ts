import { assertEquals } from "jsr:@std/assert@^1";
import { authorEmails, repoCommits, repoLines, resolveAuthors } from "../src/git.ts";
import { CliError } from "../src/errors.ts";

function run(cwd: string, args: string[]): void {
  const result = new Deno.Command("git", {
    cwd,
    args,
    stdout: "null",
    stderr: "piped",
  }).outputSync();
  if (!result.success) throw new Error(new TextDecoder().decode(result.stderr));
}
function commit(
  cwd: string,
  message: string,
  file: string,
  content: string,
): string {
  Deno.writeTextFileSync(`${cwd}/${file}`, content);
  run(cwd, ["add", file]);
  run(cwd, ["commit", "-m", message]);
  const result = new Deno.Command("git", {
    cwd,
    args: ["rev-parse", "HEAD"],
    stdout: "piped",
  }).outputSync();
  return new TextDecoder().decode(result.stdout).trim();
}

Deno.test("repoCommits parses trailers, old literal newlines, months, and changed lines", () => {
  const dir = Deno.makeTempDirSync();
  run(dir, ["init", "-q"]);
  run(dir, ["config", "user.name", "Fixture"]);
  run(dir, ["config", "user.email", "fixture@example.com"]);
  const aiSha = commit(
    dir,
    "AI change\n\nCo-Authored-By: Claude (opus 5.5) <noreply@anthropic.com>",
    "a.ts",
    "one\ntwo\n",
  );
  const humanSha = commit(dir, "Human change", "b.ts", "three\n");
  const oldSha = commit(
    dir,
    String
      .raw`Old format\n\nCo-Authored-By: Claude (opus 5.5) <noreply@anthropic.com>`,
    "c.ts",
    "four\nfive\n",
  );
  const rows = repoCommits(dir, /^fixture@example\.com$/i, undefined);
  const bySha = new Map(rows.map((row) => [row.sha, row]));
  assertEquals(rows.length, 3);
  assertEquals(bySha.get(aiSha)?.ai, [["Claude", "opus 5.5"]]);
  assertEquals(bySha.get(humanSha)?.ai, []);
  assertEquals(bySha.get(oldSha)?.ai, [["Claude", "opus 5.5"]]);
  assertEquals(bySha.get(aiSha)?.month.length, 7);
  assertEquals(bySha.get(aiSha)?.lines, 2);
  assertEquals(repoLines(dir, undefined)[aiSha], 2);
});

Deno.test("repoLines skips lockfiles", () => {
  const dir = Deno.makeTempDirSync();
  run(dir, ["init", "-q"]);
  run(dir, ["config", "user.name", "Fixture"]);
  run(dir, ["config", "user.email", "fixture@example.com"]);
  Deno.writeTextFileSync(`${dir}/deno.lock`, "lock\n");
  Deno.writeTextFileSync(`${dir}/src.ts`, "source\n");
  run(dir, ["add", "."]);
  run(dir, ["commit", "-m", "initial"]);
  const result = new Deno.Command("git", {
    cwd: dir,
    args: ["rev-parse", "HEAD"],
    stdout: "piped",
  }).outputSync();
  assertEquals(
    repoLines(dir, undefined)[new TextDecoder().decode(result.stdout).trim()],
    1,
  );
});

Deno.test("authorEmails: literals pass, patterns exit with the reason", async () => {
  const dir = Deno.makeTempDirSync();
  const file = `${dir}/authors.txt`;
  const previous = Deno.env.get("GITSTATS_AUTHORS");
  try {
    // Escaped literals, anchors, plus signs and plain dots are all one address.
    Deno.writeTextFileSync(
      file,
      "^me\\+tag@example\\.com$\nplain@example.com\nbot@localhost\n",
    );
    Deno.env.set("GITSTATS_AUTHORS", file);
    assertEquals(await authorEmails(), [
      "me+tag@example.com",
      "plain@example.com",
      "bot@localhost",
    ]);

    // An alternation is not one address, and neither is the catch-all.
    for (const bad of ["dsf@(localhost|invalid)", ".*"]) {
      Deno.writeTextFileSync(file, `${bad}\n`);
      const error = await authorEmails().catch((e: Error) => e.message);
      assertEquals(
        typeof error === "string" && error.includes("not a plain email"),
        true,
        `${bad} must be rejected`,
      );
    }
  } finally {
    if (previous === undefined) Deno.env.delete("GITSTATS_AUTHORS");
    else Deno.env.set("GITSTATS_AUTHORS", previous);
    Deno.removeSync(dir, { recursive: true });
  }
});

/** Run `body` with HOME and the git config in an empty folder, GITSTATS_AUTHORS
 * unset, so neither the operator's file nor their git identity leaks in. */
async function isolated(
  body: (home: string) => Promise<void>,
): Promise<void> {
  const home = Deno.makeTempDirSync();
  const saved: Record<string, string | undefined> = {};
  const env: Record<string, string | undefined> = {
    HOME: home,
    GIT_CONFIG_GLOBAL: `${home}/gitconfig`,
    GIT_CONFIG_NOSYSTEM: "1",
    GITSTATS_AUTHORS: undefined,
  };
  for (const [key, value] of Object.entries(env)) {
    saved[key] = Deno.env.get(key);
    if (value === undefined) Deno.env.delete(key);
    else Deno.env.set(key, value);
  }
  try {
    await body(home);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
    Deno.removeSync(home, { recursive: true });
  }
}
const rejection = (p: Promise<unknown>): Promise<CliError> =>
  p.catch((e: CliError) => e) as Promise<CliError>;

Deno.test("resolveAuthors: an unreadable GITSTATS_AUTHORS path is a usage error", async () => {
  await isolated(async (home): Promise<void> => {
    Deno.env.set("GITSTATS_AUTHORS", `${home}/nope.txt`);
    const error = await rejection(resolveAuthors());
    assertEquals(
      error.message,
      `GITSTATS_AUTHORS points to ${home}/nope.txt, which could not be read. Nothing was run.`,
    );
    assertEquals(error.exitCode, 2);
  });
});

Deno.test("resolveAuthors: no file, but a git config address, counts that address", async () => {
  await isolated(async (home): Promise<void> => {
    Deno.writeTextFileSync(`${home}/gitconfig`, "[user]\n\temail = me+tag@example.com\n");
    const authors = await resolveAuthors();
    assertEquals(authors.fallback, { reason: "missing", email: "me+tag@example.com" });
    assertEquals(new RegExp(authors.lines[0], "i").test("me+tag@example.com"), true);
    assertEquals(authors.path, "~/.config/gitstats/authors.txt");
    // With no address at all, nothing counts.
    Deno.removeSync(`${home}/gitconfig`);
    const error = await rejection(resolveAuthors());
    assertEquals(
      error.message,
      "I could not tell which commits are yours. Add your email to ~/.config/gitstats/authors.txt. Nothing was run.",
    );
    assertEquals(error.exitCode, 2);
  });
});

Deno.test("resolveAuthors: an empty file falls back; a pattern that does not compile names itself", async () => {
  await isolated(async (home): Promise<void> => {
    Deno.writeTextFileSync(`${home}/gitconfig`, "[user]\n\temail = me@example.com\n");
    Deno.mkdirSync(`${home}/.config/gitstats`, { recursive: true });
    Deno.writeTextFileSync(`${home}/.config/gitstats/authors.txt`, "# nothing yet\n");
    const empty = await resolveAuthors();
    assertEquals(empty.fallback?.reason, "empty");
    Deno.writeTextFileSync(`${home}/.config/gitstats/authors.txt`, "^me@example\\.com$\n(\n");
    const error = await rejection(resolveAuthors());
    assertEquals(
      error.message.startsWith('Author pattern "(" is not a valid regular expression. Check '),
      true,
    );
    assertEquals(error.exitCode, 1);
  });
});

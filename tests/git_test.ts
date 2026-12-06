import { assertEquals } from "jsr:@std/assert@^1";
import { repoCommits, repoLines } from "../src/git.ts";
import type { SessionIndex } from "../src/index.ts";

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
  const index: SessionIndex = { lookup: () => null };
  const rows = repoCommits(dir, /^fixture@example\.com$/i, undefined, index);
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

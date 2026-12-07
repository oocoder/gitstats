import { assertEquals } from "jsr:@std/assert@^1";
import { analyzeCommit, type RawCommit } from "../src/commit.ts";

const raw = (email: string, body: string, sha = "abc"): RawCommit => ({
  sha,
  email,
  month: "2026-12",
  body,
  lines: 12,
});

Deno.test("analyzeCommit parses trailers and canonicalizes co-authors", () => {
  assertEquals(
    analyzeCommit(
      raw("me@example.com", "subject\n\nCo-Authored-By: Codex (gpt-6.2 astra) <bot@openai.com>"),
      /^me@example\.com$/i,
    ),
    {
      sha: "abc",
      ai: [["Codex", "gpt-6.2 astra"]],
      month: "2026-12",
      lines: 12,
    },
  );
});

Deno.test("analyzeCommit leaves unmatched and unclassified commits unattributed", () => {
  assertEquals(analyzeCommit(raw("other@example.com", "human"), /^me@/i), null);
  assertEquals(analyzeCommit(raw("me@example.com", "human"), /^me@/i)?.ai, []);
});

Deno.test("analyzeCommit keeps a weak label as itself, without guessing", () => {
  const result = analyzeCommit(
    raw("me@example.com", "subject\n\nCo-Authored-By: pi (unknown model) <dev@pi.dev>"),
    /^me@example\.com$/i,
  );
  assertEquals(result?.ai, [["PI", "unknown model"]]);
});

Deno.test("analyzeCommit maps the DSF bot email to the DSF harness", () => {
  const result = analyzeCommit(raw("dsf@noreply.pensi.work", "subject"), /^dsf@/i);
  assertEquals(result?.ai, [["DSF", "unknown model"]]);
});

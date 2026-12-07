import { assertEquals } from "jsr:@std/assert@^1";
import { analyzeCommit, type RawCommit } from "../src/commit.ts";
import type { SessionIndex } from "../src/index.ts";

const raw = (email: string, body: string, sha = "abc"): RawCommit => ({
  sha,
  email,
  month: "2026-12",
  body,
  lines: 12,
});
const noIndex: SessionIndex = { lookup: () => null };

Deno.test("analyzeCommit parses trailers and canonicalizes co-authors", () => {
  assertEquals(
    analyzeCommit(
      raw("me@example.com", "subject\n\nCo-Authored-By: Codex (gpt-6.2 astra) <bot@openai.com>"),
      /^me@example\.com$/i,
      noIndex,
    ),
    {
      sha: "abc",
      ai: [["Codex", "gpt-6.2 astra"]],
      month: "2026-12",
      lines: 12,
      inferred: false,
    },
  );
});

Deno.test("analyzeCommit leaves unmatched and unclassified commits unattributed", () => {
  assertEquals(analyzeCommit(raw("other@example.com", "human"), /^me@/i, noIndex), null);
  assertEquals(analyzeCommit(raw("me@example.com", "human"), /^me@/i, noIndex)?.ai, []);
});

Deno.test("analyzeCommit infers a matching attribution from the session index", () => {
  const index: SessionIndex = {
    lookup: (sha, subject) =>
      sha === "abc" && subject === "subject" ? ["Claude", "opus 5.5"] : null,
  };
  const result = analyzeCommit(raw("me@example.com", "subject\n\nbody"), /^me@/i, index);
  assertEquals(result?.ai, [["Claude", "opus 5.5"]]);
  assertEquals(result?.inferred, true);
});

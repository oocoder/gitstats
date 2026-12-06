import { assertEquals } from "jsr:@std/assert@^1";
import { pythonRound, summarize } from "../src/summarize.ts";
import type { CommitRow, Summary } from "../src/types.ts";

const row = (
  sha: string,
  ai: [string, string][],
  month: string,
  lines: number,
  inferred = false,
): CommitRow => ({ sha, ai, month, lines, inferred });

const ROWS: CommitRow[] = [
  row("a", [["Codex", "gpt-6.2 astra"]], "2026-02", 100),
  row("b", [], "2026-01", 10),
  row(
    "c",
    [["Claude", "opus 5.5"], ["Codex", "gpt-6.2 astra"]],
    "2026-02",
    50,
    true,
  ),
  row("d", [["PI", "unknown model"]], "2026-01", 0),
  row("e", [["Claude", "fable 6.1"]], "2026-01", 30),
  row("f", [], "2026-02", 20),
  row("g", [["Claude", "opus 5.5"]], "2025-12", 7, true),
];

// Output of the Python summarize() on the same rows (json.dumps order).
const WANT: Summary = {
  commits: 7,
  ai_commits: 5,
  inferred: 2,
  ai_pct: 71.4,
  lines: 217,
  ai_lines: 187,
  ai_lines_pct: 86.2,
  by_family: { Anthropic: 3, OpenAI: 1, Unknown: 1 },
  by_harness: { Claude: 3, Codex: 1, PI: 1 },
  by_harness_model: {
    "Claude (opus 5.5)": 2,
    "Codex (gpt-6.2 astra)": 1,
    "PI (unknown model)": 1,
    "Claude (fable 6.1)": 1,
  },
  lines_by_family: { OpenAI: 100, Anthropic: 87, "Unattributed": 30, Unknown: 0 },
  by_month: {
    "2025-12": { Anthropic: 1 },
    "2026-01": { "Unattributed": 1, Unknown: 1, Anthropic: 1 },
    "2026-02": { OpenAI: 1, Anthropic: 1, "Unattributed": 1 },
  },
  month_detail: {
    "2025-12": {
      commits: 1,
      ai: 1,
      lines: 7,
      ai_lines: 7,
      harness: { Claude: 1 },
    },
    "2026-01": {
      commits: 3,
      ai: 2,
      lines: 40,
      ai_lines: 30,
      harness: { "Unattributed": 1, "Ollama/PI": 1, Claude: 1 },
    },
    "2026-02": {
      commits: 3,
      ai: 2,
      lines: 170,
      ai_lines: 150,
      harness: { Codex: 1, Claude: 1, "Unattributed": 1 },
    },
  },
};

Deno.test("summarize: values match the Python baseline", () => {
  assertEquals(summarize(ROWS), WANT);
});

Deno.test("summarize: key order matches the Python baseline exactly", () => {
  // assertEquals ignores key order; JSON text does not.
  assertEquals(
    JSON.stringify(summarize(ROWS), null, 1),
    JSON.stringify(WANT, null, 1),
  );
  assertEquals(Object.keys(summarize(ROWS)), [
    "commits",
    "ai_commits",
    "inferred",
    "ai_pct",
    "lines",
    "ai_lines",
    "ai_lines_pct",
    "by_family",
    "by_harness",
    "by_harness_model",
    "lines_by_family",
    "by_month",
    "month_detail",
  ]);
});

Deno.test("summarize: month order is independent of row order", () => {
  const s = summarize([...ROWS].reverse());
  assertEquals(Object.keys(s.by_month), ["2025-12", "2026-01", "2026-02"]);
  assertEquals(Object.keys(s.month_detail), ["2025-12", "2026-01", "2026-02"]);
});

Deno.test("summarize: empty input", () => {
  assertEquals(summarize([]), {
    commits: 0,
    ai_commits: 0,
    inferred: 0,
    ai_pct: 0,
    lines: 0,
    ai_lines: 0,
    ai_lines_pct: 0,
    by_family: {},
    by_harness: {},
    by_harness_model: {},
    lines_by_family: {},
    by_month: {},
    month_detail: {},
  });
});

Deno.test("summarize: only human commits", () => {
  const s = summarize([row("x", [], "2026-03", 5), row("y", [], "2026-03", 0)]);
  assertEquals(s.ai_pct, 0);
  assertEquals(s.ai_lines_pct, 0);
  assertEquals(s.lines_by_family, { "Unattributed": 5 });
  assertEquals(s.by_month, { "2026-03": { "Unattributed": 2 } });
  assertEquals(s.month_detail["2026-03"].harness, { "Unattributed": 2 });
});

Deno.test("pythonRound: round-half-to-even on the exact binary value", () => {
  assertEquals(pythonRound(12.5, 0), 12); // exact tie -> even
  assertEquals(pythonRound(13.5, 0), 14);
  assertEquals(pythonRound(0.25, 1), 0.2); // exact tie -> even
  assertEquals(pythonRound(0.75, 1), 0.8);
  assertEquals(pythonRound(0.35, 1), 0.3); // 0.35 is 0.34999... in binary
  assertEquals(pythonRound(2.675, 2), 2.67);
  assertEquals(pythonRound(12.25, 1), 12.2);
  assertEquals(pythonRound(-0.25, 1), -0.2);
  assertEquals(pythonRound(100 / 6 * 5, 1), 83.3);
  assertEquals(pythonRound(100 * 1 / 8, 1), 12.5);
  assertEquals(pythonRound(99.95, 1), 100); // 99.95 is 99.9500000000000028...
});

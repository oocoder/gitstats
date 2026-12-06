import { assertEquals } from "jsr:@std/assert@^1";
import { fixed, pct, renderTextReport } from "../src/report.ts";
import type { Summary } from "../src/types.ts";

const base: Summary = {
  commits: 1234,
  ai_commits: 8,
  inferred: 0,
  ai_pct: 0.6,
  lines: 1500000,
  ai_lines: 10,
  ai_lines_pct: 12,
  by_family: { Anthropic: 6, "Open-weight": 2 },
  by_harness: { Claude: 6, "Ollama/PI": 2 },
  by_harness_model: {},
  lines_by_family: {},
  by_month: {},
  month_detail: {},
};

Deno.test("renderTextReport exact output", () => {
  const expected = [
    "== T: 1234 commits, 8 AI co-authored (0.6%); lines changed 1,500,000, AI 12.0%",
    "  by family  (share of AI commits)",
    `    ${"Anthropic".padEnd(42)}     6 (75.0%)`,
    `    ${"Open-weight".padEnd(42)}     2 (25.0%)`,
    "  by harness  (share of AI commits)",
    `    ${"Claude".padEnd(42)}     6 (75.0%)`,
    `    ${"Ollama/PI".padEnd(42)}     2 (25.0%)`,
  ].join("\n");
  assertEquals(renderTextReport("T", base), expected);
});

Deno.test("zero denominators", () => {
  assertEquals(pct(3, 0), "    3");
  const s: Summary = {
    ...base,
    commits: 0,
    ai_commits: 0,
    ai_pct: 0,
    lines: 0,
    ai_lines_pct: 0,
    by_family: {},
    by_harness: {},
  };
  assertEquals(
    renderTextReport("Z", s),
    "== Z: 0 commits, 0 AI co-authored (0.0%); lines changed 0, AI 0.0%",
  );
});

Deno.test("pct width and half-even rounding", () => {
  assertEquals(pct(100, 100), "  100 (100.0%)");
  assertEquals(fixed(0.5, 0), "0");
  assertEquals(fixed(1.5, 0), "2");
  assertEquals(fixed(2.5, 0), "2");
  assertEquals(fixed(0.125, 2), "0.12");
  assertEquals(fixed(0.15, 1), "0.1"); // binary value is below the tie
});

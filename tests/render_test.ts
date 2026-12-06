import { assert, assertStringIncludes } from "jsr:@std/assert@^1";
import { renderHtml } from "../src/render.ts";
import type { Summary, Totals } from "../src/types.ts";

const mk = (commits: number, ai: number): Summary => ({
  commits,
  ai_commits: ai,
  inferred: 1,
  ai_pct: 50,
  lines: 1000,
  ai_lines: 500,
  ai_lines_pct: 50,
  by_family: { Anthropic: ai },
  by_harness: { Claude: ai },
  by_harness_model: { "Claude (opus 5.5)": ai },
  lines_by_family: { Anthropic: 500, "No AI": 500 },
  by_month: { "2026-12": { Anthropic: ai, "No AI": commits - ai } },
  month_detail: {
    "2026-12": {
      commits,
      ai,
      lines: 1000,
      ai_lines: 500,
      harness: { Claude: ai, "No AI": commits - ai },
    },
  },
});

const total: Totals = { ...mk(10, 5), repos: 2 };
const html = renderHtml(
  total,
  { "a&b<c": mk(10, 5), plain: mk(2, 1) },
  "scope'x",
);

Deno.test("title, KPIs and scope escaping", () => {
  assertStringIncludes(html, "<title>AI Contribution</title>");
  assertStringIncludes(html, '<div class="kl">commits across 2 repos</div>');
  assertStringIncludes(html, '<div class="k">50%</div>');
  assertStringIncludes(html, "scope&#x27;x");
});

Deno.test("legend classes", () => {
  assertStringIncludes(html, 'class="sw f-NoAI"');
  assertStringIncludes(html, 'class="sw f-Openweight"');
});

Deno.test("month chart column", () => {
  assertStringIncludes(html, 'title="2026-12: 10 commits, 50% AI"');
  assertStringIncludes(
    html,
    '<div class="clab">26/12</div><div class="cpct">50%</div>',
  );
  assertStringIncludes(html, "<td>Dec 2026</td>");
  assertEq(html.split('<div class="col">').length - 1, 18);
});

Deno.test("repo table escapes names and sorts by commits", () => {
  assertStringIncludes(html, "<td>a&amp;b&lt;c</td>");
  assert(html.indexOf("a&amp;b") < html.indexOf("<td>plain</td>"));
});

function assertEq(a: number, b: number): void {
  assert(a === b, `${a} !== ${b}`);
}

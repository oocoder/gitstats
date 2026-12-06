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
  lines_by_family: { Anthropic: 500, "Unattributed": 500 },
  by_month: { "2026-12": { Anthropic: ai, "Unattributed": commits - ai } },
  month_detail: {
    "2026-12": {
      commits,
      ai,
      lines: 1000,
      ai_lines: 500,
      harness: { Claude: ai, "Unattributed": commits - ai },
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
  assertStringIncludes(html, "by lines changed (1,000 lines)");
});

Deno.test("legend classes", () => {
  assertStringIncludes(html, 'class="sw f-Unattributed"');
  assertStringIncludes(html, 'class="sw f-Openweight"');
});

Deno.test("month chart column", () => {
  assertStringIncludes(html, 'title="2026-12: 10 commits, 50% AI-assisted"');
  assertStringIncludes(
    html,
    '<div class="clab">26/12</div><div class="cpct">50%</div>',
  );
  assertStringIncludes(html, "AI by commits");
  assertStringIncludes(html, "2026-12 · Anthropic: 5 commits");
  assertStringIncludes(html, "<td>Dec 2026</td>");
  assertEq(html.split('<div class="col">').length - 1, 6);
});

Deno.test("chart window anchors to the data; empty months read as n/a", () => {
  // Fixture has data only in 2026-12: the window must start near the data,
  // not 18 months back, and zero months must not claim "0% AI".
  assertStringIncludes(html, '<div class="cpct">n/a</div>');
  assertStringIncludes(html, 'title="2026-07: no commits"');
  assertStringIncludes(html, 'title="2026-11: no commits"');
});

Deno.test("month chart pct uses month_detail, not the by_month family sum", () => {
  // Real pipeline shape: by_month carries only AI family counts, never an
  // Unattributed key. Regression: sum(by_month) == ai would show "100%" always.
  const realistic: Totals = {
    ...total,
    by_month: { "2026-12": { Anthropic: 5 } },
  };
  const h = renderHtml(realistic, { plain: mk(2, 1) }, "scope");
  assertStringIncludes(h, '<div class="cpct">50%</div>');
  assert(!h.includes('<div class="cpct">100%</div>'));
});

Deno.test("repo table escapes names and sorts by commits", () => {
  assertStringIncludes(html, "<td>a&amp;b&lt;c</td>");
  assert(html.indexOf("a&amp;b") < html.indexOf("<td>plain</td>"));
});

Deno.test("harness card: title, legend counts, columns, data-h", () => {
  assertStringIncludes(html, "<h2>Harness usage per month</h2>");
  assertStringIncludes(html, 'aria-label="Harness usage per month, stacked columns"');
  assertStringIncludes(html, '<span class="lg" data-h="claude" tabindex="0">');
  assertStringIncludes(html, "Claude <em>5</em>");
  assertStringIncludes(html, "Unattributed <em>5</em>");
  assertStringIncludes(html, 'data-h="unattr"');
  assertStringIncludes(html, "2026-12 · Claude: 5 commits (50%)");
  assertEq(html.split('<div class="hcol">').length - 1, 6);
  assertStringIncludes(html, "2026-11: 0 commits");
  assertStringIncludes(
    html,
    'style="grid-template-columns:96px repeat(6,minmax(14px,1fr))"',
  );
  assert(html.indexOf("Harness usage per month") < html.indexOf("<h2>Month by month"));
  assert(html.indexOf("Claude <em>") < html.indexOf("Unattributed <em>"));
});

Deno.test("harness legend counts are all-time, matching the By harness bars", () => {
  // The chart shows 5 (the windowed month_detail), the legend must show the
  // all-time by_harness number, same as the bars card.
  const t2: Totals = { ...total, by_harness: { Claude: 7 } };
  const h2 = renderHtml(t2, { plain: mk(2, 1) }, "s");
  assertStringIncludes(h2, "Claude <em>7</em>");
  assertStringIncludes(h2, "2026-12 · Claude: 5 commits (50%)");
});

Deno.test("singular commit wording", () => {
  const t1: Totals = { ...mk(1, 1), repos: 1 };
  const h1 = renderHtml(t1, { plain: mk(1, 1) }, "s");
  assertStringIncludes(h1, 'title="2026-12: 1 commit, 100% AI-assisted"');
  assertStringIncludes(h1, "2026-12: 1 commit");
  assertStringIncludes(h1, "2026-12 · Claude: 1 commit (100%)");
});

Deno.test("bars carry their harness color; small shares read <1%", () => {
  assertStringIncludes(html, '<div class="brow" data-h="claude">');
  assertStringIncludes(html, "background:var(--hc,var(--anthropic))");
  const t3: Totals = { ...total, by_harness: { Claude: 1 }, ai_commits: 300 };
  const h3 = renderHtml(t3, { plain: mk(2, 1) }, "s");
  assertStringIncludes(h3, "<em><1%</em>");
  assert(!h3.includes("<em>0%</em>"));
});

Deno.test("heatmap rows, toggle, shared popover", () => {
  assertStringIncludes(
    html,
    'repeat(6,minmax(14px,1fr))"><span class="hname lg" data-h="claude">Claude</span>',
  );
  assertStringIncludes(html, 'class="hc b2"');
  assertStringIncludes(html, 'class="hc b0"');
  assertStringIncludes(html, '<input type="checkbox" id="hshare">');
  assertStringIncludes(html, "Show as share of month");
  assertStringIncludes(html, '<div id="htip" popover="manual"');
  assertStringIncludes(html, "prefers-reduced-motion:no-preference");
});

Deno.test("unattributed wording in notes and headers", () => {
  assertStringIncludes(html, "AI by lines");
  assertStringIncludes(html, "no co-author line and no surviving log match");
  assertStringIncludes(html, "It is one of three things");
  assertStringIncludes(html, "agents are building and you're steering");
  assert(!/non-AI|No AI/i.test(html));
});

function assertEq(a: number, b: number): void {
  assert(a === b, `${a} !== ${b}`);
}

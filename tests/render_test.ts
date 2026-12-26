import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@^1";
import { harnessPalette, pageHarnesses, renderHtml, shareCardData } from "../src/render.ts";
import { CARD, FAMILY_COLORS, HARNESS_COLORS } from "../src/palette.ts";
import type { Tone } from "../src/palette.ts";
import type { Summary, Totals } from "../src/types.ts";

const mk = (commits: number, ai: number): Summary => ({
  commits,
  ai_commits: ai,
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
);

Deno.test("headline escapes harness names; the page names no folders", () => {
  assertStringIncludes(html, "<title>AI Contribution</title>");
  assertStringIncludes(html, "across 2 repos");
  // The scan scope must never reach the page.
  assert(!html.includes("~/"));
});

Deno.test("lead card: window share from month_detail, change line, all-time line, tooltip", () => {
  // Window Jul to Dec 2026 holds the one fixture month: 5 of 10.
  assertStringIncludes(
    html,
    '<div class="kl">AI-assisted by commits, Jul 2026 - Dec 2026</div><div class="k">50%</div><div class="la">50% all time</div></div>',
  );
  assertStringIncludes(
    html,
    '<div class="card lead" title="Jul 2026 - Dec 2026: 5 of 10 commits AI-assisted (50%). 12 months before: no commits.">',
  );
  // No commits in the twelve months before: no change line at all.
  assertEquals(html.split('class="ld"').length - 1, 0);
  assertStringIncludes(style, ".lead .k{font-size:44px");

  const md = (commits: number, ai: number) => ({
    commits,
    ai,
    lines: 1,
    ai_lines: 0,
    harness: { Claude: ai },
  });
  const and = (before: Record<string, ReturnType<typeof md>>): string =>
    renderHtml({ ...total, month_detail: { ...before, ...total.month_detail } }, {});
  // The twelve months before the window are 2025-07 to 2026-06; the 4 and
  // 20 commit months fall in it, a 99 commit month just outside does not.
  const up = and({ "2025-07": md(20, 8), "2026-06": md(4, 2), "2025-06": md(99, 0) });
  assertStringIncludes(
    up,
    '12 months before: 10 of 24 commits AI-assisted (42%)."><div class="kl">',
  );
  assertStringIncludes(
    up,
    '<div class="ld">↑ up 8 points against the 12 months before</div><div class="la">50% all time</div>',
  );
  const down = and({ "2025-07": md(20, 16) });
  assertStringIncludes(
    down,
    '<div class="ld">↓ down 30 points against the 12 months before</div>',
  );
  assertStringIncludes(
    and({ "2025-07": md(20, 10) }),
    '<div class="ld">→ level with the 12 months before</div>',
  );
  // Fewer than five commits on either side: the earlier share, neutrally.
  assertStringIncludes(
    and({ "2025-07": md(4, 2) }),
    '<div class="ld">50% in the 12 months before</div>',
  );
  // History shorter than 24 months: the earlier period is named at its true length.
  const short = and({ "2026-06": md(20, 10) });
  assertStringIncludes(
    short,
    '<div class="ld">→ level with the 1 month before</div>',
  );
  assertStringIncludes(
    short,
    "1 month before: 10 of 20 commits AI-assisted (50%).",
  );
  assertStringIncludes(
    and({ "2025-10": md(20, 10) }),
    '<div class="ld">→ level with the 9 months before</div>',
  );
  const few = renderHtml({
    ...total,
    month_detail: { "2026-12": md(3, 1) },
  }, {});
  assertStringIncludes(
    few,
    '<div class="card lead" title="Jul 2026 - Dec 2026: 1 of 3 commits AI-assisted (33%). 12 months before: no commits.">',
  );
  assertStringIncludes(few, '<div class="k">33%</div><div class="la">50% all time</div></div>');
  // The window's share comes from month_detail, never from ai_pct.
  const stale = renderHtml({ ...total, ai_pct: 99, month_detail: { "2026-12": md(10, 2) } }, {});
  assertStringIncludes(stale, '<div class="k">20%</div><div class="la">');
});

Deno.test("strip: three tiles in one card, caption, runner-up, dashes", () => {
  assertStringIncludes(
    html,
    '<div class="card strip"><div class="scap">All time, Dec 2026</div><div class="tiles"><div class="tile"><div class="k">10</div><div class="kl">across 2 repos</div></div><div class="tile"><div class="k">50%</div><div class="kl">500 of 1,000 lines changed</div></div><div class="tile" title="Claude 5"><div class="k">Claude</div><div class="kl">5 of 5 AI-assisted commits</div></div></div></div>',
  );
  assertStringIncludes(style, ".tile+.tile{border-left:1px solid var(--line)");
  assertEquals((html.match(/<div class="tile[" ]/g) ?? []).length, 3);
  // Lines tile prints AI lines of all lines, even when the pct field disagrees.
  const lines = renderHtml({ ...total, ai_lines: 250, ai_lines_pct: 90 }, {});
  assertStringIncludes(lines, '<div class="kl">250 of 1,000 lines changed</div>');
  // The tile names the leader; the tooltip lists the top three by count,
  // in that order whatever order the counters came in.
  const two = renderHtml({
    ...total,
    ai_commits: 839,
    by_harness: { Claude: 189, Codex: 186, Cursor: 480 },
  }, {});
  assertStringIncludes(
    two,
    '<div class="tile" title="Cursor 480 · Claude 189 · Codex 186"><div class="k">Cursor</div><div class="kl">480 of 839 AI-assisted commits</div></div>',
  );
  // A runner-up within 3 points of the leader is named.
  assertStringIncludes(
    renderHtml(
      { ...total, ai_commits: 839, by_harness: { Claude: 189, Codex: 186, Cursor: 5 } },
      {},
    ),
    '<div class="tile" title="Claude 189 · Codex 186 · Cursor 5"><div class="k">Claude</div><div class="kl">189 of 839 AI-assisted commits, Codex 186</div></div>',
  );
  // Unattributed is the most common label here, but never a harness.
  const unattr = renderHtml({
    ...total,
    by_harness: { Unattributed: 900, Claude: 100 },
    ai_commits: 100,
  }, {});
  assertStringIncludes(
    unattr,
    '<div class="tile" title="Claude 100"><div class="k">Claude</div><div class="kl">100 of 100 AI-assisted commits</div></div>',
  );
  // Caption falls back to the generation month when there is no life range.
  assertStringIncludes(html, '<div class="scap">All time, Dec 2026</div>');
});

Deno.test("remote chrome is opt-in; the caveat line is data facts only", () => {
  const remote = renderHtml(total, {}, {
    shortfall: "Could not finish a repo; showing saved commits.",
  });
  assertEquals(remote.includes('class="mode"'), false);
  assertStringIncludes(remote, "Could not finish a repo; showing saved commits.");
  // The GitHub-mode fact lives inside the lines definition, once.
  assertStringIncludes(
    remote,
    "commits are counted on default branches only, and line counts come from GitHub itself",
  );
  assertEquals(remote.split("In GitHub mode").length - 1, 1);
  assertEquals(html.includes("lockfiles and other generated"), false);
  assertEquals(remote.includes("already saved"), false);
  assertEquals(html.includes("remote-footnote"), false);
});

Deno.test("the subtitle names the source: local checkouts, or GitHub in remote mode", () => {
  // Local wording is unchanged; GitHub mode says so in the subtitle, with
  // the same Generated stamp after it.
  assertStringIncludes(
    html,
    '<div class="sub">From the Co-Authored-By lines in your commits. Generated ',
  );
  const remote = renderHtml(total, {}, {});
  assertStringIncludes(
    remote,
    '<div class="sub">From the Co-Authored-By lines in commits on GitHub. Generated ',
  );
  assert(/Generated \d{4}-\d{2}-\d{2} \d{2}:\d{2}\.<\/div><\/header>/.test(remote));
  assertEquals(remote.split("Generated ").length - 1, 1);
  assert(!remote.includes("in your commits"));
  assert(!html.includes("commits on GitHub"));
  // With nothing to show either mode keeps its own wording.
  assertStringIncludes(
    renderHtml({ ...mk(0, 0), repos: 0 }, {}, {}),
    "in commits on GitHub. Generated ",
  );
});

Deno.test("family share card: legend is a table of family, commit share, line share", () => {
  // Only the families present get a row, in the legend's fixed order.
  assertStringIncludes(
    html,
    '<table class="ftab"><thead><tr><th scope="col">Model family</th><th class="n" scope="col">Share of commits</th><th class="n" scope="col">Share of lines</th></tr></thead><tbody><tr><td><span class="sw f-Anthropic"></span>Anthropic</td><td class="n">50%</td><td class="n">50%</td></tr><tr><td><span class="sw f-Unattributed"></span>Unattributed</td><td class="n">50%</td><td class="n">50%</td></tr></tbody></table>',
  );
  assert(!html.includes('class="sw f-Openweight"'));
  const mixed = renderHtml({
    ...total,
    by_family: { Anthropic: 5, "Open-weight": 3, Google: 1 },
    ai_commits: 9,
    by_month: {},
  }, {});
  assertStringIncludes(
    mixed,
    '<span class="sw f-Anthropic"></span>Anthropic</td><td class="n">50%</td><td class="n">50%</td></tr><tr><td><span class="sw f-Openweight"></span>Open-weight</td><td class="n">30%</td><td class="n">0%</td></tr><tr><td><span class="sw f-Google"></span>Google</td><td class="n">10%</td><td class="n">0%</td></tr><tr><td><span class="sw f-Unattributed"></span>Unattributed</td><td class="n">10%</td><td class="n">50%</td>',
  );
  // The two stacked bars stay, each segment with its own tooltip.
  assertStringIncludes(html, '<div class="srow"><span>Commits</span><div class="stack">');
  assertStringIncludes(html, 'title="Anthropic: 5 (50%)"');
});

Deno.test("month chart column", () => {
  // The fixture month is partial only while the real calendar month matches.
  // The month's percentage lives in the column's tooltip, never under it.
  assert(/data-t="2026-12: 10 commits, 50% AI-assisted(, so far)?"/.test(html));
  assert(!html.includes('class="cpct"'));
  assertStringIncludes(html, '<div class="htot">10</div>');
  assertStringIncludes(html, "AI by commits");
  assertStringIncludes(html, "2026-12 · Anthropic: 5 commits");
  assert(/<td>Dec 2026 ?(<em class="sofar">so far<\/em>)?<\/td>/.test(html));
  // Six columns in each of the two views.
  assertEq(html.split('<div class="hcol').length - 1, 12);
});

Deno.test("one monthly card with a CSS-only view switch", () => {
  assert(!/<span id="wt-[a-z-]+">Commits per month by model family<\/span>/.test(html));
  assertEq(html.split("Harness usage per month").length - 1, 0);
  // Two radios: harness checked by default, so a page without script, or
  // without :has(), shows the harness view.
  assertStringIncludes(
    html,
    '<fieldset class="views"><legend class="vh">Stack by</legend><span class="chip"><input type="radio" name="cview" id="v-harness" checked><label for="v-harness">By harness</label></span><span class="chip"><input type="radio" name="cview" id="v-family"><label for="v-family">By model family</label></span></fieldset>',
  );
  assertStringIncludes(
    html,
    'role="img" tabindex="0" aria-label="Commits per month by harness, Jul 2026 - Dec 2026" aria-details="tbl-cols-h"',
  );
  assertStringIncludes(style, ".view-f,.legend.lg-f{display:none}");
  assertStringIncludes(
    style,
    ".hchart:has(#v-family:checked) .view-f{display:grid}",
  );
  assertStringIncludes(
    style,
    ".hchart:has(#v-family:checked) .legend.lg-f{display:flex}",
  );
  assertStringIncludes(
    style,
    ".hchart:has(#v-family:checked) .view-h,.hchart:has(#v-family:checked) .legend.lg-h{display:none}",
  );
  // The chips are labels next to their inputs: keyboard focus shows on them.
  assertStringIncludes(
    style,
    ".views input:focus-visible+label{outline:2px solid var(--ink)",
  );
  assertStringIncludes(style, ".views input:checked+label{");
  assert(!/\.views input\{[^}]*display:none/.test(style));
  // The copied image names the view it was taken in.
  assertStringIncludes(widgetScript, '" · by model family":" · by harness"');
  assertStringIncludes(widgetScript, '" · share of month"');
  assertStringIncludes(widgetScript, 'CSS.supports("selector(:has(*))")');
  // Totals sit above the bars and drop out when a column is too narrow.
  assertStringIncludes(style, "@container (max-width:42px){.htot{display:none}}");
});

Deno.test("chart window anchors to the data; empty months read a dash, never n/a", () => {
  // Fixture has data only in 2026-12: the window must start near the data,
  // with minimum-width padding, and zero months must not claim "0% AI".
  assertStringIncludes(html, '<div class="htot">–</div>');
  assertStringIncludes(html, 'data-t="2026-07: no commits');
  assertStringIncludes(html, 'data-t="2026-11: no commits');
  assert(!html.includes('<div class="htot">0</div>'));
  assert(!html.includes("n/a"));
});

Deno.test("chart window is capped at 12 columns", () => {
  const byMonth: Record<string, Record<string, number>> = {};
  const monthDetail: Totals["month_detail"] = {};
  for (let offset = 19; offset >= 0; offset--) {
    const monthIndex = 11 - offset;
    const year = 2026 + Math.floor(monthIndex / 12);
    const month = ((monthIndex % 12) + 12) % 12 + 1;
    const key = `${year}-${String(month).padStart(2, "0")}`;
    byMonth[key] = { Anthropic: 1 };
    monthDetail[key] = {
      commits: 1,
      ai: 1,
      lines: 1,
      ai_lines: 1,
      harness: { Claude: 1 },
    };
  }
  const t: Totals = { ...total, by_month: byMonth, month_detail: monthDetail };
  const h = renderHtml(t, {});
  assertEq(h.split('<div class="hcol').length - 1, 24);
  // Oldest on the left, newest on the right.
  assert(h.indexOf('<span class="hcl">26/01</span>') < h.indexOf('<span class="hcl">26/12</span>'));
  assert(!h.includes('<span class="hcl">25/12</span>'));
});

Deno.test("month chart pct uses month_detail, not the by_month family sum", () => {
  // Real pipeline shape: by_month carries only AI family counts, not an
  // Unattributed key. Regression: sum(by_month) == ai would show "100%" always.
  const realistic: Totals = {
    ...total,
    by_month: { "2026-12": { Anthropic: 5 } },
  };
  const h = renderHtml(realistic, { plain: mk(2, 1) });
  assertStringIncludes(h, 'data-t="2026-12: 10 commits, 50% AI-assisted, so far">');
  assert(!h.includes("100% AI-assisted"));
  // The family legend sums to the columns: 5 with a line, 5 without.
  assertStringIncludes(h, "Anthropic <em>5</em>");
  assertStringIncludes(h, "Unattributed <em>5</em>");
});

Deno.test("repo table escapes names, sorts by commits, truncates long names", () => {
  // The full name is in the title; the cell text truncates with an ellipsis.
  assertStringIncludes(html, '<td><span class="rn" title="a&amp;b&lt;c">a&amp;b&lt;c</span></td>');
  assertStringIncludes(
    style,
    ".rn{display:block;max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
  );
  assert(
    html.indexOf('title="a&amp;b&lt;c"') <
      html.indexOf('<span class="rn" title="plain">plain</span>'),
  );
});

Deno.test("monthly card: title, window label, legend counts, columns, data-h", () => {
  assertStringIncludes(
    html,
    '<div class="hh"><h2 aria-labelledby="wt-commits-by-month"><span id="wt-commits-by-month">Commits per month</span></h2><label class="tgl"><input type="checkbox" id="hshare"><span class="tk"></span>Show as share of month</label><span class="win">Jul 2026 - Dec 2026</span><button type="button" class="wbtn" hidden aria-label="Copy Commits per month as an image',
  );
  assertStringIncludes(html, '<span class="lg" data-h="claude">');
  // Window counts: the legend sums to the columns (5 AI + 5 without a line).
  assertStringIncludes(html, "Claude <em>5</em>");
  assertStringIncludes(html, "Unattributed <em>5</em>");
  assertStringIncludes(html, 'data-h="unattr"');
  assertStringIncludes(html, "2026-12 · Claude: 5 commits (50%)");
  // Both views draw the six window months.
  assertEq(html.split('<div class="hcol').length - 1, 12);
  assertStringIncludes(html, "2026-11: 0 commits");
  // Chart columns, the month header and every heatmap row share one grid.
  assertEq(
    html.split(
      'style="grid-template-columns:96px repeat(6,minmax(30px,1fr));min-width:300px"',
    ).length - 1,
    2 + 1 + 2,
  );
  assert(html.indexOf("Commits per month") < html.indexOf("wt-month-by-month"));
  assert(html.indexOf("Claude <em>") < html.indexOf("Unattributed <em>"));
});

Deno.test("the harness legend counts the window, not all time", () => {
  // All-time says 7; the one month shown holds 5, so the legend says 5.
  const t2: Totals = { ...total, by_harness: { Claude: 7 } };
  const h2 = renderHtml(t2, { plain: mk(2, 1) });
  assertStringIncludes(h2, "Claude <em>5</em>");
  assert(!h2.includes("Claude <em>7</em>"));
  assertStringIncludes(h2, "2026-12 · Claude: 5 commits (50%)");
});

Deno.test("months read oldest first in both charts and the heatmap", () => {
  const chart = html.slice(
    html.indexOf('<div class="cgrid view-h'),
    html.indexOf('<div class="cgrid view-f'),
  );
  assert(
    chart.indexOf('data-t="2026-07: 0 commits"') < chart.indexOf('data-t="2026-12: 10 commits'),
  );
  const heat = html.slice(
    html.indexOf('class="hrow hmonths"'),
    html.indexOf("</div>", html.indexOf('class="hrow hmonths"')),
  );
  assertStringIncludes(heat, '<span class="hcl">26/07</span><span class="hcl">26/08</span>');
  assert(heat.indexOf("26/07") < heat.indexOf("26/12"));
  // The column totals read 5 without a line plus 5 with one, per month.
  assertStringIncludes(html, 'data-t="2026-12: 10 commits, so far"');
});

Deno.test("heatmap tiers scale to the window's largest cell", () => {
  // Largest cell is 5 (Claude and Unattributed in 2026-12): both darkest.
  assertStringIncludes(
    html,
    'class="hc b4" data-h="claude" data-t="2026-12 · Claude: 5 commits"',
  );
  assertStringIncludes(html, 'class="hc b4" data-h="unattr"');
  assertStringIncludes(html, 'class="hc b0"');
});

Deno.test("Unattributed is never a top harness", () => {
  assertStringIncludes(html, "<td>Claude 50%</td>");
  assert(!html.includes("<td>Unattributed"));
  assertStringIncludes(html, '<div class="tile" title="Claude 5"><div class="k">Claude</div>');
});

Deno.test("every card states its window on screen", () => {
  // Windowed cards carry the chart window; all-time cards the whole span.
  assertStringIncludes(html, '<span class="win">Jul 2026 - Dec 2026</span>');
  assertStringIncludes(html, '<span class="win">Dec 2026</span>');
  assertEq(html.split('<span class="win">').length - 1, 6);
});

Deno.test("no commits: lead card with dashes, one empty card, no strip, charts or tables, never 0", () => {
  const zero: Totals = {
    ...mk(0, 0),
    repos: 0,
    ai_pct: NaN,
    lines: 0,
    ai_lines: 0,
    ai_lines_pct: NaN,
    by_harness: {},
    by_harness_model: {},
    by_month: {},
    month_detail: {},
  };
  const z = renderHtml(zero, {});
  // One short card: what gitstats reads and the command to run again.
  assertStringIncludes(
    z,
    '<div class="card empty"><h2>No commits to show yet</h2><p>None matched your authors file so far. gitstats reads the commit history of your local checkouts and counts the commits whose author email matches a pattern in that file. Check the patterns, then run <code>gitstats --local</code> again.</p></div>',
  );
  assertEquals(z.split('<div class="card').length - 1, 2);
  // The lead card stays, as the design asks, with a dash and no change or all-time line.
  assertStringIncludes(z, '<div class="k">–</div></div><div class="card empty">');
  const body = z.slice(z.indexOf("<main>"), z.indexOf("</main>"));
  for (
    const gone of [
      'class="card strip"',
      "hchart",
      "hmap",
      ' wcv"',
      "wbtn",
      "<table",
      "legend",
      'class="tile"',
      "brow",
      "share of month",
    ]
  ) assertEquals(body.includes(gone), false, gone);
  // Definitions still close the page; the header and subtitle stay.
  assertStringIncludes(z, '<details class="note"><summary>Definitions</summary>');
  assert(z.indexOf("</details>") > z.indexOf('class="card empty"'));
  assertStringIncludes(
    z,
    '<div class="sub">From the Co-Authored-By lines in your commits. Generated ',
  );
  // GitHub mode also names the sign-in and the plain command.
  const remote = renderHtml(zero, {}, {});
  assertStringIncludes(
    remote,
    "gitstats reads the commit history of your GitHub repositories over the network",
  );
  assertStringIncludes(
    remote,
    "Check the patterns, sign in with gh or set GITHUB_TOKEN, then run <code>gitstats</code> again.",
  );
  assertEquals(remote.split('<div class="card').length - 1, 2);
  // Nothing reads as a zero or a missing value.
  for (
    const bad of [
      'class="k">0%',
      '<div class="k">0</div>',
      "0 lines changed",
      "across 0 repos",
      "n/a",
      "NaN",
    ]
  ) assertEquals(z.includes(bad), false, bad);
});

Deno.test("the generation month is marked partial, others are not", () => {
  const now = new Date();
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const t: Totals = {
    ...total,
    by_month: { [key]: total.by_month["2026-12"] },
    month_detail: { [key]: total.month_detail["2026-12"] },
  };
  const h = renderHtml(t, {});
  assertStringIncludes(
    h,
    '<div class="hcol partial"><div class="htot">10</div><div class="hbar" data-t="' +
      `${key}: 10 commits, 50% AI-assisted, so far` + '">',
  );
  assertStringIncludes(
    h,
    '<div class="hcol partial"><div class="htot">10</div><div class="hbar" data-t="' +
      `${key}: 10 commits, so far` + '">',
  );
  assertStringIncludes(h, 'class="sofar">so far</em></td>');
  assert(!h.includes('data-t="2026-05: 0 commits, so far"'));
});

Deno.test("singular commit wording", () => {
  const t1: Totals = { ...mk(1, 1), repos: 1 };
  const h1 = renderHtml(t1, { plain: mk(1, 1) });
  assert(/data-t="2026-12: 1 commit, 100% AI-assisted(, so far)?"/.test(h1));
  assert(/2026-12: 1 commit(, so far)?"/.test(h1));
  assertStringIncludes(h1, "2026-12 · Claude: 1 commit (100%)");
});

Deno.test("ranked cards: bars scale to the top value; name and count on the row, share in its tooltip", () => {
  assertStringIncludes(
    html,
    '<div class="brow" data-h="claude" title="Claude: 5 commits, 100% of AI-assisted commits"><span class="blabel">Claude</span><span class="btrack"><span class="bar" style="width:100.0%"></span></span><span class="bval">5</span></div>',
  );
  // Unattributed is its own neutral row, scaled against the same top value.
  assertStringIncludes(
    html,
    '<div class="brow" data-h="unattr" title="Unattributed: 5 commits, 50% of all commits"><span class="blabel">Unattributed</span><span class="btrack"><span class="bar" style="width:100.0%"></span></span><span class="bval">5</span></div>',
  );
  // A model row keeps its harness colour; the bar is the harness's.
  assertStringIncludes(
    html,
    '<div class="brow" data-h="claude" title="Claude (opus 5.5): 5 commits, 100% of AI-assisted commits"><span class="blabel">Claude (opus 5.5)</span><span class="btrack"><span class="bar2" style="width:100.0%"></span>',
  );
  // Both bar classes take the row's harness colour; the fallback is Other.
  assertStringIncludes(
    style,
    ".bar,.bar2{display:block;height:100%;background:var(--hc,var(--h-other))",
  );
  // The largest value fills the track; the rest follow it.
  const scaled = renderHtml({
    ...total,
    by_harness: { Claude: 8, Codex: 4 },
    ai_commits: 12,
  }, {});
  assertStringIncludes(
    scaled,
    '<span class="bar" style="width:100.0%"></span></span><span class="bval">8</span>',
  );
  assertStringIncludes(
    scaled,
    'title="Codex: 4 commits, 33% of AI-assisted commits"><span class="blabel">Codex</span><span class="btrack"><span class="bar" style="width:50.0%"></span></span><span class="bval">4</span>',
  );
  // The old inline share is gone from the value cell.
  assert(!/bval">[^<]*<em>/.test(html));
  // Small shares read <1%, in the tooltip.
  const t3: Totals = { ...total, by_harness: { Claude: 1 }, ai_commits: 300 };
  const h3 = renderHtml(t3, { plain: mk(2, 1) });
  assertStringIncludes(h3, 'title="Claude: 1 commit, &lt;1% of AI-assisted commits"');
  assert(!h3.includes("<em>0%</em>"));
});

const harnessCard = (h: string): string =>
  h.slice(h.indexOf("wt-by-harness"), h.indexOf("wt-top-models"));
const rowNames = (card: string): string[] =>
  [...card.matchAll(/<span class="blabel">(.*?)<\/span>/g)].map((m) => m[1]);

Deno.test("ranked cards: past six harnesses the rest fold into one grey Other row; Unattributed stays apart", () => {
  const seven = {
    Claude: 50,
    Codex: 40,
    "Ollama/PI": 30,
    PI: 20,
    Cursor: 10,
    DSF: 5,
    "pensi-agent": 1,
  };
  const many = harnessCard(
    renderHtml({ ...total, by_harness: seven, ai_commits: 156, commits: 200 }, {}),
  );
  // Five named rows, then Other with the sum of the two that follow.
  assertEquals(rowNames(many), [
    "Claude",
    "Codex",
    "Ollama/PI",
    "PI",
    "Cursor",
    "Other (2 harnesses)",
    "Unattributed",
  ]);
  assertStringIncludes(
    many,
    '<div class="brow" data-h="other" title="Other, DSF 5 · pensi-agent 1: 6 commits, 4% of AI-assisted commits"><span class="blabel">Other (2 harnesses)</span><span class="btrack"><span class="bar" style="width:12.0%"></span></span><span class="bval">6</span></div>',
  );
  assert(!many.includes('<span class="blabel">DSF'));
  assertStringIncludes(style, "[data-h=other]{--hc:var(--h-other)}");
  // Six or fewer: every harness keeps its own row and colour, no Other.
  const { "pensi-agent": _drop, ...six } = seven;
  const few = harnessCard(
    renderHtml({ ...total, by_harness: six, ai_commits: 155, commits: 200 }, {}),
  );
  assertEquals(rowNames(few), [
    "Claude",
    "Codex",
    "Ollama/PI",
    "PI",
    "Cursor",
    "DSF",
    "Unattributed",
  ]);
  assert(!few.includes("Other ("));
  assertStringIncludes(
    few,
    '<span class="blabel">DSF</span><span class="btrack"><span class="bar" style="width:10.0%">',
  );
  // Unattributed never counts toward the six: with it leading all time the
  // card still names six harnesses and keeps it as the last, neutral row.
  const unattr = harnessCard(
    renderHtml({
      ...total,
      commits: 1000,
      ai_commits: 155,
      by_harness: { ...six, Unattributed: 900 },
    }, {}),
  );
  assertEquals(rowNames(unattr), [
    "Claude",
    "Codex",
    "Ollama/PI",
    "PI",
    "Cursor",
    "DSF",
    "Unattributed",
  ]);
  assertStringIncludes(
    unattr,
    'data-h="unattr" title="Unattributed: 845 commits, 84% of all commits"',
  );
  assert(!unattr.includes("Other ("));
  // Top models fold the same way, by model.
  const top = renderHtml({
    ...total,
    by_harness_model: {
      "Claude (opus 5.5)": 50,
      "Claude (opus 4.6)": 40,
      "Codex (gpt-6.2)": 30,
      "Codex (gpt-5)": 20,
      "Ollama/PI (glm-5.3)": 10,
      "Ollama/PI (deepseek)": 5,
      "PI (glm-5.4)": 1,
    },
    ai_commits: 156,
  }, {});
  const topCard = top.slice(top.indexOf("wt-top-models"), top.indexOf("wt-by-repo"));
  assertEquals(rowNames(topCard).slice(0, 6), [
    "Claude (opus 5.5)",
    "Claude (opus 4.6)",
    "Codex (gpt-6.2)",
    "Codex (gpt-5)",
    "Ollama/PI (glm-5.3)",
    "Other (2 models)",
  ]);
  assertStringIncludes(
    topCard,
    'data-h="other" title="Other, Ollama/PI (deepseek) 5 · PI (glm-5.4) 1: 6 commits, 4% of AI-assisted commits"><span class="blabel">Other (2 models)</span><span class="btrack"><span class="bar2" style="width:12.0%">',
  );
});

Deno.test("month table: exactly the chart window, newest first, a dash row for an empty month", () => {
  const rows = (h: string): string[] => {
    const card = h.slice(h.indexOf("wt-month-by-month"), h.indexOf("wt-family-share"));
    return [...card.slice(card.indexOf("<tbody>")).matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => m[1]);
  };
  // The window is Jul to Dec 2026; only Dec has commits.
  const r = rows(html);
  assertEquals(r.length, 6);
  assert(r[0].startsWith('<td>Dec 2026 <em class="sofar">so far</em></td>'), r[0]);
  assertEquals(r.slice(1).length, 5);
  assertEquals(
    r[5],
    '<td>Jul 2026</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td>–</td>',
  );
  // Newest first.
  assertEquals(
    r.map((x) => x.slice(4, 12)),
    ["Dec 2026", "Nov 2026", "Oct 2026", "Sep 2026", "Aug 2026", "Jul 2026"],
  );
  // Months older than the window never reach the table; a full year fills
  // twelve rows even when the data runs twenty months back.
  // The window follows by_month, the chart's source, as it does for the chart.
  const year: Totals = {
    ...total,
    by_month: {
      "2025-06": { OpenAI: 9 },
      "2026-01": { Unattributed: 3 },
      "2026-12": total.by_month["2026-12"],
    },
    month_detail: {
      ...total.month_detail,
      "2026-01": { commits: 3, ai: 0, lines: 1, ai_lines: 0, harness: {} },
      "2025-06": { commits: 9, ai: 9, lines: 1, ai_lines: 1, harness: { Codex: 9 } },
    },
  };
  const y = rows(renderHtml(year, {}));
  assertEquals(y.length, 12);
  assertEquals(y.at(-1)?.slice(4, 12), "Jan 2026");
  assert(!y.join().includes("2025"));
  // A month with commits and none AI-assisted reads 0%, never a dash; a
  // month with no commits at all is the dash row.
  assertStringIncludes(
    y.at(-1) ?? "",
    '<td>Jan 2026</td><td class="n">3</td><td class="n">0%</td><td class="n">0%</td>',
  );
});

Deno.test("heatmap rows, toggle, shared popover", () => {
  assertStringIncludes(
    html,
    'min-width:300px"><span class="hname lg" data-h="claude">Claude</span>',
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
  assertStringIncludes(html, "Unattributed means no line");
  assertStringIncludes(html, "The utility never guesses");
  assert(!html.includes("How to read it"));
  assert(!html.includes("inferr"));
  assert(!/non-AI|No AI/i.test(html));
});

const detail = (
  commits: number,
  ai: number,
  harness: Record<string, number>,
): Totals["month_detail"][string] => ({
  commits,
  ai,
  lines: 1,
  ai_lines: 0,
  harness,
});
const cardOf = (h: string): string =>
  h.slice(h.indexOf('<div class="cgrid view-h'), h.indexOf('<div id="htip"'));
const monthCard = (t: Totals): string => cardOf(renderHtml(t, {}));

Deno.test("stack order: largest AI series on the baseline, Unattributed on top", () => {
  // One month, three harnesses plus the commits without a line.
  const t: Totals = {
    ...total,
    by_harness: { Claude: 9, Codex: 4, Cursor: 2 },
    month_detail: {
      "2026-12": detail(20, 12, { Claude: 7, Codex: 3, Cursor: 2, Unattributed: 8 }),
    },
  };
  const card = monthCard(t);
  const col = card.slice(card.indexOf('data-t="2026-12: 20 commits'));
  const column = col.slice(0, col.indexOf("</div></div>"));
  // The bar is a reversed flex column, so DOM order is bottom to top.
  assertEquals(column.match(/data-h="[a-z]+"/g), [
    'data-h="claude"',
    'data-h="codex"',
    'data-h="cursor"',
    'data-h="unattr"',
  ]);
  assertStringIncludes(style, ".hseg:last-child,.cseg:last-child{border-radius:4px 4px 0 0}");
  // The legend counts the window and closes with Unattributed.
  const legend = card.slice(card.indexOf('class="legend lg-h"'));
  assertStringIncludes(
    legend,
    'Claude <em>7</em></span><span class="lg" data-h="codex"><span class="sw hs"></span>Codex <em>3</em></span><span class="lg" data-h="cursor"><span class="sw hs"></span>Cursor <em>2</em></span><span class="lg" data-h="unattr"><span class="sw hs"></span>Unattributed <em>8</em>',
  );
  // Unattributed is the most common label, but never a top harness.
  assert(legend.indexOf("Unattributed <em>") > legend.indexOf("Cursor <em>"));
  // Family view: Unknown is the top coloured segment, under Unattributed.
  const fam = {
    ...total,
    by_month: { "2026-12": { Anthropic: 7, OpenAI: 3, Unknown: 2 } },
    month_detail: { "2026-12": detail(20, 12, { Claude: 7 }) },
  };
  const fcard = monthCard(fam);
  const fcol = fcard.slice(fcard.indexOf('data-t="2026-12: 20 commits, 60%'));
  assertEquals(
    fcol.slice(0, fcol.indexOf("</div></div>")).match(/class="cseg f-[A-Za-z]+"/g),
    [
      'class="cseg f-Anthropic"',
      'class="cseg f-OpenAI"',
      'class="cseg f-Unknown"',
      'class="cseg f-Unattributed"',
    ],
  );
  assertStringIncludes(
    fcard,
    'Anthropic <em>7</em></span><span class="lg"><span class="sw f-OpenAI"></span>OpenAI <em>3</em></span><span class="lg"><span class="sw f-Unknown"></span>Unknown <em>2</em></span><span class="lg"><span class="sw f-Unattributed"></span>Unattributed <em>8</em>',
  );
});

Deno.test("window legend: largest first, ties in all-time rank, window only", () => {
  // Cursor leads all time, but Claude leads the window: Claude is first.
  const windowLeads = monthCard({
    ...total,
    by_harness: { Cursor: 100, Claude: 9 },
    month_detail: {
      "2026-12": detail(20, 12, { Claude: 9, Cursor: 3, Unattributed: 8 }),
    },
  });
  assert(windowLeads.indexOf("Claude <em>9</em>") < windowLeads.indexOf("Cursor <em>3</em>"));
  // A tie keeps the all-time rank: Cursor before Claude.
  const tie = monthCard({
    ...total,
    by_harness: { Cursor: 90, Claude: 9 },
    month_detail: {
      "2026-12": detail(22, 12, { Claude: 7, Cursor: 7, Unattributed: 10 }),
    },
  });
  assertStringIncludes(
    tie,
    'Cursor <em>7</em></span><span class="lg" data-h="claude"><span class="sw hs"></span>Claude <em>7</em>',
  );
  // A harness with commits all time but none in the window is not listed.
  const elsewhere = monthCard({
    ...total,
    by_harness: { PI: 50, Claude: 9 },
    month_detail: {
      "2026-12": detail(17, 9, { Claude: 9, Unattributed: 8 }),
    },
  });
  assert(!elsewhere.includes("PI <em>"));
  assert(!elsewhere.includes('data-h="pi"'));
  assertStringIncludes(elsewhere, "Claude <em>9</em>");
});

Deno.test("heatmap: every tier against a maximum of 4", () => {
  const months: Record<string, Totals["month_detail"][string]> = {};
  // The window is the six months to 2026-12; counts 4, 3, 2, 1 then none.
  const counts: [string, number][] = [
    ["2026-12", 4],
    ["2026-11", 3],
    ["2026-10", 2],
    ["2026-09", 1],
  ];
  for (const [k, n] of counts) months[k] = detail(n, n, { Claude: n });
  const t: Totals = {
    ...total,
    by_harness: { Claude: 10 },
    month_detail: months,
  };
  const card = monthCard(t);
  const cell = (k: string, tier: number): string =>
    `class="hc b${tier}" data-h="claude" data-t="${k} · Claude: ${
      { 4: "4 commits", 3: "3 commits", 2: "2 commits", 1: "1 commit" }[tier] ??
        "0 commits"
    }"`;
  assertStringIncludes(card, cell("2026-12", 4));
  assertStringIncludes(card, cell("2026-11", 3));
  assertStringIncludes(card, cell("2026-10", 2));
  assertStringIncludes(card, cell("2026-09", 1));
  assertStringIncludes(card, cell("2026-08", 0));
  // Rows follow the legend; the month header is shared with the chart.
  assertStringIncludes(card, '<span class="hname lg" data-h="claude">Claude</span>');
  assertStringIncludes(card, '<span class="hcl">26/09</span><span class="hcl">26/10</span>');
});

const monthName = (key: string): string =>
  `${
    [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ][Number(key.slice(5)) - 1]
  } ${key.slice(0, 4)}`;

Deno.test("a window month other than the generation month is not partial", () => {
  const d = new Date();
  d.setMonth(d.getMonth() - 2);
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const t: Totals = {
    ...total,
    by_month: { [key]: total.by_month["2026-12"] },
    month_detail: { [key]: total.month_detail["2026-12"] },
  };
  const h = renderHtml(t, {});
  assertStringIncludes(h, `data-t="${key}: 10 commits">`);
  assertStringIncludes(h, `<td>${monthName(key)}</td>`);
  // Not the generation month: no column, bar tooltip or table row is partial.
  assert(!cardOf(h).includes(" partial"));
  assert(!h.includes("so far"));
});

function assertEq(a: number, b: number): void {
  assert(a === b, `${a} !== ${b}`);
}

const when = new Date(2026, 11, 6);
const big: Totals = {
  ...mk(1234, 760),
  repos: 7,
  ai_pct: 61.6,
  lines: 98765,
  ai_lines_pct: 41.2,
  by_harness: { Claude: 500, Codex: 180, Cursor: 50, PI: 30 },
  month_detail: {
    "2026-03": { commits: 1, ai: 0, lines: 1, ai_lines: 0, harness: {} },
    "2026-12": { commits: 2, ai: 1, lines: 1, ai_lines: 0, harness: {} },
  },
};

Deno.test("shareCardData: hero, scale and lines numbers", () => {
  const c = shareCardData(big, when);
  assertEquals(c.hero, "62%");
  assertEquals(c.heroLabel, "AI-assisted, by commits");
  assertEquals(c.scale, "1,234 commits · 7 repos");
  assertEquals(c.topLine, "Top harness: Claude");
  assertEquals(c.linesLine, "98,765 lines changed, 41% AI-assisted");
  assertEquals(c.brand, "GITSTATS");
  assertEquals(c.footer, "Mar to Dec 2026 · gitstats");
  assert(!c.footer.includes("repos"));
});

Deno.test("shareCardData: bar is capped at three segments with Other", () => {
  const c = shareCardData(big, when);
  assertEquals(c.segments.map((g) => g.label), ["Claude", "Codex", "Other"]);
  assertEquals(c.segments.map((g) => g.pct), ["41%", "15%", "6%"]);
  assertEquals(c.segments[0].color, "--h-claude");
  const one = shareCardData({ ...big, by_harness: { Claude: 760 } }, when);
  assertEquals(one.segments.map((g) => g.label), ["Claude"]);
});

Deno.test("shareCardData: weak scale line drops the repos count", () => {
  assertEquals(shareCardData({ ...big, repos: 1 }, when).scale, "1,234 commits");
  assertEquals(shareCardData({ ...mk(5, 2), repos: 4 }, when).scale, "5 commits");
  assertEquals(shareCardData({ ...mk(1, 1), repos: 1 }, when).scale, "1 commit");
});

Deno.test("shareCardData: zero commits never shows NaN or n/a", () => {
  const z: Totals = {
    ...mk(0, 0),
    repos: 0,
    ai_pct: NaN,
    lines: 0,
    ai_lines_pct: NaN,
    by_harness: {},
    month_detail: {},
  };
  const c = shareCardData(z, when);
  assertEquals(c.hero, "–");
  // No commits: the scale line is omitted and the lines line is a dash.
  assertEquals(c.scale, "");
  assertEquals(c.linesLine, "–");
  assertEquals(c.topLine, "No AI-assisted commits yet");
  assertEquals(c.alt, "Share card. – AI-assisted, by commits. No AI-assisted commits yet.");
  assertEquals(c.segments.length, 0);
  assertEquals(c.footer, "Dec 2026 · gitstats");
  assert(!/NaN|n\/a|undefined/.test(JSON.stringify(c)));
});

Deno.test("header copy button and status region markup", () => {
  assert(html.indexOf("<h1>") < html.indexOf('id="sharebtn"'));
  assert(html.indexOf('id="sharebtn"') < html.indexOf('<div class="sub">'));
  assertStringIncludes(html, 'class="sharebtn" hidden');
  assertStringIncludes(html, 'role="status" aria-live="polite"');
  assertStringIncludes(html, "<h1>AI Contribution</h1>");
  assertStringIncludes(
    html,
    '<div class="sub">From the Co-Authored-By lines in your commits. Generated ',
  );
  assert(/Generated \d{4}-\d{2}-\d{2} \d{2}:\d{2}\.<\/div>/.test(html));
  assertEquals(html.split("Generated ").length - 1, 1);
  assert(!html.includes("Your commits, grouped by the"));
  assert(!html.includes('<section class="card full share"'));
});

Deno.test("one closed Definitions block; no note under the month table", () => {
  assertEquals(html.split('<details class="note">').length - 1, 1);
  assertStringIncludes(html, '<details class="note"><summary>Definitions</summary>');
  assert(!/<details class="note"[^>]*\bopen/.test(html));
  assert(!html.includes('<div class="note"'));
  const defs = html.slice(
    html.indexOf('<details class="note">'),
    html.indexOf("</details>", html.indexOf('<details class="note">')),
  );
  assertEquals(defs.split("<p>").length - 1, 3);
  assertStringIncludes(
    defs,
    "<p>An AI-assisted commit carries an AI co-author line. That doesn't mean the AI wrote every line. When a commit carries several, the first line names the primary harness.</p>",
  );
  assertStringIncludes(
    defs,
    "<p>Lines changed means added plus deleted, excluding lockfiles, binaries and any file changing more than 5,000 lines in one commit (generated files or data). </p>",
  );
  assertStringIncludes(
    defs,
    "<p>The trailer decides: a commit is what its Co-Authored-By line says. Attributed means a recognized line. Unknown means a line is present but its harness or model was not recognized. Unattributed means no line. The utility never guesses.</p>",
  );
  assertEquals(html.split("What the columns are").length - 1, 0);
  assertEquals(html.split("The utility reports what commit trailers say").length - 1, 0);
  // It closes the page, after the last card.
  assert(html.lastIndexOf("</details>") > html.indexOf("wt-by-repo"));
});

Deno.test("share data blob escapes less-than in harness names", () => {
  assertStringIncludes(html, 'id="sharedata"');
  const evil = renderHtml({ ...total, by_harness: { "<b>": 5 } }, {});
  assertStringIncludes(evil, "Top harness: \\u003cb>");
  assert(!evil.includes("Top harness: <b>"));
});

Deno.test("share script writes a Promise-backed ClipboardItem", () => {
  assertStringIncludes(html, 'new ClipboardItem({"image/png":png})');
  assertStringIncludes(html, "navigator.clipboard.write([new ClipboardItem");
  assertStringIncludes(html, "W*S");
  assertStringIncludes(html, "getComputedStyle(d.documentElement)");
});

Deno.test("layout: one shared grid, wide screens in columns, phones in one column", () => {
  // Every card is a child of the one twelve-column grid; nothing can push
  // it wider than the viewport.
  assertStringIncludes(
    style,
    "main{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:12px;max-width:1080px",
  );
  assertStringIncludes(style, "main>*{grid-column:1/-1;min-width:0}");
  // Two cards side by side from 760 px; the tiles stack up to 760 px.
  assertStringIncludes(style, "@media (min-width:760px){.half{grid-column:span 6}}");
  assertStringIncludes(style, "@media (max-width:759px){.tiles{grid-template-columns:1fr}");
  // Wide screens: the content is capped, the lead takes a narrower column,
  // the month table and the family table share a row, no card stretches.
  assertStringIncludes(
    style,
    "@media (min-width:1360px){main{max-width:min(1480px,calc(100vw - 48px));padding:32px 24px 56px}.lead{grid-column:span 5}.strip{grid-column:span 7}.half,.side{grid-column:span 4}}",
  );
  assert(!style.includes(".kpis"));
  assert(!style.includes(".grid2"));
  // Wide tables and the chart scroll inside their own card.
  assertStringIncludes(style, ".tw{overflow-x:auto;max-width:100%}.tw table{min-width:640px}");
  assertStringIncludes(style, ".mwrap{overflow-x:auto}");
  assertEquals(html.split('<div class="tw">').length - 1, 2);
  // Ranked rows give the track room on a phone.
  assertStringIncludes(
    style,
    "@media (max-width:759px){.brow{grid-template-columns:minmax(0,2fr) minmax(0,1fr) auto;gap:8px}}",
  );
});

Deno.test("phone scroll sign: a right-edge fade on a wrapper around each scroller, never in the way", () => {
  // One wrapper per scroller: the monthly chart and the two wide tables.
  assertEquals(html.split('<div class="mfade"><div class="mwrap">').length - 1, 1);
  assertEquals(html.split('<div class="mfade"><div class="tw">').length - 1, 2);
  // The fade is a pseudo-element of the wrapper (a scroller's own would
  // scroll away with its content), 16 px wide, from transparent to the card
  // colour so it works in both themes, and it never takes a pointer.
  assertStringIncludes(
    style,
    '.mfade{position:relative}.mfade::after{content:"";position:absolute;right:0;top:0;bottom:0;width:16px;background:linear-gradient(to right,transparent,var(--card));pointer-events:none}',
  );
  const fadeRule = style.slice(
    style.indexOf(".mfade::after{"),
    style.indexOf("}", style.indexOf(".mfade::after{")),
  );
  assertStringIncludes(fadeRule, "pointer-events:none");
  assert(!/pointer-events:auto/.test(fadeRule));
  // With no script the fade shows at phone width only, where the chart
  // and tables overflow; from 760 px the script must say there is more.
  assertStringIncludes(style, "@media (min-width:760px){.mfade::after{display:none}}");
  assertStringIncludes(style, '.mfade[data-canscroll="yes"]::after{display:block}');
  assertStringIncludes(style, '.mfade[data-canscroll="no"]::after{display:none}');
  // The page script sets that state on each wrapper: more content to the
  // right, and not yet scrolled to the end of it; it tracks scroll and resize.
  assertStringIncludes(widgetScript, 'w.dataset.canscroll=more?"yes":"no"');
  assertStringIncludes(
    widgetScript,
    "const more=s.scrollWidth>s.clientWidth+1&&s.scrollLeft+s.clientWidth<s.scrollWidth-1",
  );
  assertStringIncludes(widgetScript, 'd.querySelectorAll(".mfade")');
  assertStringIncludes(widgetScript, 's.addEventListener("scroll",()=>setFade(w),{passive:true})');
  assertStringIncludes(widgetScript, 'addEventListener("resize",()=>setFade(w))');
  // The fade is the one gradient besides the Unknown hatch, and it sits on
  // a pseudo-element, which the copy tracer never walks: the copied chart
  // images carry no fade and warn about nothing.
  assertEquals(html.split('class="mfade" style').length - 1, 0);
});

const WIDGETS: [string, string][] = [
  ["Commits per month", "commits-by-month"],
  ["Month by month", "month-by-month"],
  ["Model family share: commits vs lines changed", "family-share"],
  ["By harness (AI commits)", "by-harness"],
  ["Top models (AI commits)", "top-models"],
  ["By repo", "by-repo"],
];
const widgetScript = html.split("<script>").at(-1) ?? "";
const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));

Deno.test("exactly the six widget cards carry the widget marker", () => {
  const cards = html.split(/(?=<div class="card[ "])/).slice(1);
  const marked = cards.filter((c) => /^<div class="card[^"]* wcv"/.test(c));
  assertEquals(
    marked.map((c) => c.match(/<span id="wt-[a-z-]+">(.*?)<\/span>/)?.[1]),
    WIDGETS.map(([h]) => h),
  );
  // The lead card and the strip stay unmarked.
  assertEquals(cards.length - marked.length, 2);
  assert(/^<div class="card lead"/.test(cards[0]));
  assert(/^<div class="card strip"/.test(cards[1]));
});

Deno.test("widget buttons: hidden, labelled, pinned to the row's far right", () => {
  assertEquals(html.split('class="wbtn"').length - 1, 6);
  for (const [heading, file] of WIDGETS) {
    const label = `Copy ${heading} as an image`;
    // The button is the LAST child of the card's header row; in the monthly
    // card the share toggle sits between the title and the button.
    const mid = file === "commits-by-month"
      ? '<label class="tgl"><input type="checkbox" id="hshare"><span class="tk"></span>Show as share of month</label>'
      : "";
    assertStringIncludes(
      html,
      `<div class="hh"><h2 aria-labelledby="wt-${file}"><span id="wt-${file}">${heading}<\/span></h2>${mid}<span class="win">`,
    );
    assertStringIncludes(
      html,
      `</span><button type="button" class="wbtn" hidden aria-label="${label}" title="${label}" data-file="ai-contribution-${file}.png" data-head="${heading}" data-range="`,
    );
  }
  // Every button carries the months its chart covers.
  assert(!/data-range=""/.test(html));
  assertStringIncludes(style, ".wbtn[hidden]{display:none}");
  // The row, not an inline span, anchors the button: wrapping titles can
  // never break its position.
  assert(!style.includes(".wa"));
  assert(!style.includes(".twrap"));
  // The Month by month export skips notes, the Definitions block included.
  assertStringIncludes(
    html,
    '<div class="card full wcv"><div class="hh"><h2 aria-labelledby="wt-month-by-month"><span id="wt-month-by-month">Month by month</span></h2>',
  );
  assert(widgetScript.includes('skip:".hh,h2,.wbtn,.note,details,.vh,.data,.drow"'));
  // Revealed from the heading row only, never on plot hover.
  assertStringIncludes(
    style,
    ".wcv:has(>.hh:hover) .wbtn,.wcv:has(>.hh:focus-within) .wbtn{opacity:1;pointer-events:auto;transition-delay:.15s}",
  );
  assert(!style.includes(".wcv:hover .wbtn"));
});

Deno.test("shared widget status bubble starts empty", () => {
  assertStringIncludes(html, '<span id="wmsg" role="status" aria-live="polite"></span>');
  assertStringIncludes(style, "#wmsg:not(:empty){border:1px solid var(--line)");
});

Deno.test("tracer script: layout walk, exclusions, strings and copy pipeline", () => {
  for (
    const part of [
      "selectNodeContents",
      "roundRect",
      "letterSpacing",
      "const S=2",
      "x.scale(S,S)",
      'el.matches(".wbtn,.tgl,#htip")',
      'traceCard(card,{skip:".hh,h2,.wbtn,.note,details,.vh,.data,.drow"})',
      '" · share of month"',
      'g.fillText("GITSTATS",m,fy)',
      "drawImage(t,m,tB,tw,th)",
      "b.dataset.range",
      'new ClipboardItem({"image/png":png})',
      '"Chart image copied. Paste it anywhere."',
      '"Could not copy here, so I downloaded "+name+" instead."',
      '"Could not copy or download. Try again, or take a screenshot."',
    ]
  ) assertStringIncludes(widgetScript, part);
  assert(!html.includes("surroundContents"));
  for (const [, file] of WIDGETS) assertStringIncludes(html, `ai-contribution-${file}.png`);
  new Function(widgetScript.slice(0, widgetScript.indexOf("</script>")));
});

Deno.test("guard: the stylesheet uses only paint features the tracer handles", () => {
  assert(!/box-shadow|url\(|drop-shadow/.test(style));
  const hatch = "repeating-linear-gradient(135deg,var(--f-Unknown) 0 3px,transparent 3px 6px)";
  // The family swatch and the chart hatch are the only gradients on elements
  // the tracer walks; the one other is the scroll fade, a pseudo-element.
  const fade = "linear-gradient(to right,transparent,var(--card))";
  assert(style.split(hatch).length - 1 === 2);
  assert(style.split(fade).length - 1 === 1);
  assert(!style.replaceAll(hatch, "").replaceAll(fade, "").includes("gradient("));
  assert(style.indexOf(fade) > style.indexOf(".mfade::after{"));
  assert(style.indexOf(fade) < style.indexOf("}", style.indexOf(".mfade::after{")));
});

// --- Palette wiring ---------------------------------------------------------

/** Every hex value the palette defines, both themes. */
function paletteHexes(): Set<string> {
  const out = new Set<string>();
  const add = (tone: Tone): void => {
    out.add(tone.light.toLowerCase());
    out.add(tone.dark.toLowerCase());
  };
  add(CARD);
  for (const tone of Object.values(HARNESS_COLORS)) add(tone);
  for (const tone of Object.values(FAMILY_COLORS)) add(tone);
  return out;
}

Deno.test("render.ts holds no palette colour literal: the page reads every colour from the palette", () => {
  const source = new TextDecoder().decode(
    Deno.readFileSync(new URL("../src/render.ts", import.meta.url)),
  );
  const literals = new Set(
    [...source.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase()),
  );
  // No palette value (card, harness or family, either theme) is in the source.
  const leaked = [...paletteHexes()].filter((h) => literals.has(h));
  assertEquals(leaked, []);
  // The hex values that remain are the chrome tokens only: page background,
  // ink, muted text, rules and tracks, light and dark. They mean nothing
  // beyond the page's own furniture, so they stay out of the palette.
  assertEquals([...literals].sort(), [
    "#151514", // page background, dark
    "#1d1d1b", // ink, light
    "#2a2926", // track, dark
    "#2e2d2a", // line, dark
    "#6b6a66", // muted text, light
    "#a09e98", // muted text, dark
    "#e6e4de", // line, light
    "#ecebe7", // ink, dark
    "#efede8", // track, light
    "#f7f6f3", // page background, light
  ]);
});

Deno.test("the page defines one custom property per harness key from the palette, per theme", () => {
  const light = style.slice(0, style.indexOf("@media (prefers-color-scheme:dark)"));
  const dark = style.slice(style.indexOf("@media (prefers-color-scheme:dark)"));
  // The fixture draws Claude and Unattributed only, so the page defines
  // those two and Other, nothing else.
  assertEquals(light.match(/--h-[a-z0-9]+:/g), ["--h-claude:", "--h-unattr:", "--h-other:"]);
  assertStringIncludes(light, `--h-claude:${HARNESS_COLORS.claude.light}`);
  assertStringIncludes(light, `--h-unattr:${FAMILY_COLORS.Unattributed.light}`);
  assertStringIncludes(light, `--h-other:${HARNESS_COLORS.other.light}`);
  assertStringIncludes(dark, `--h-claude:${HARNESS_COLORS.claude.dark}`);
  assertStringIncludes(dark, `--h-other:${HARNESS_COLORS.other.dark}`);
  // Surfaces and families follow the same theme switch.
  assertStringIncludes(light, `--card:${CARD.light}`);
  assertStringIncludes(dark, `--card:${CARD.dark}`);
  assertEquals(light.match(/--f-[A-Za-z]+:/g)?.map((m) => m.slice(0, -1)), [
    "--f-Anthropic",
    "--f-OpenAI",
    "--f-Openweight",
    "--f-Google",
    "--f-Unknown",
    "--f-Unattributed",
  ]);
  assertStringIncludes(light, `--f-Anthropic:${FAMILY_COLORS.Anthropic.light}`);
  assertStringIncludes(dark, `--f-Unattributed:${FAMILY_COLORS.Unattributed.dark}`);
  assertStringIncludes(light, `--f-Unknown:${FAMILY_COLORS.Unknown.light}`);
  // Unknown stays hatched in its own tone.
  assertStringIncludes(
    style,
    `.f-Unknown{background:repeating-linear-gradient(135deg,var(--f-Unknown) 0 3px,transparent 3px 6px),var(--track);--hc:var(--f-Unknown)}`,
  );
  // A colour rule and a hover-isolate rule exist per present key, and no
  // rule names a key the page does not draw.
  for (const k of ["claude", "unattr", "other"]) {
    assertStringIncludes(style, `[data-h=${k}]{--hc:var(--h-${k})}`);
    assertStringIncludes(
      style,
      `.hchart:has([data-h=${k}]:is(:hover,:focus-visible)) [data-h=${k}]`,
    );
  }
  assert(!style.includes("data-h=pi]"));
});

Deno.test("an unknown harness takes a free hue; the next ones join Other", () => {
  // Five named harnesses, so DSF's hue is free. The sixth name (unknown to
  // the palette) takes it; the seventh and eighth both fold into Other grey.
  const names = [
    "Claude",
    "Codex",
    "Ollama/PI",
    "PI",
    "Cursor",
    "pensi-agent",
    "acme-bot",
    "zeta",
    "Unattributed",
  ];
  const p = harnessPalette(names);
  assertEquals(p.keyOf("pensi-agent"), "u1");
  assertEquals(p.tones.u1, HARNESS_COLORS.dsf);
  assertEquals(p.keyOf("acme-bot"), "other");
  assertEquals(p.keyOf("zeta"), "other");
  assertEquals(p.tones.other, HARNESS_COLORS.other);
  // Named harnesses keep their own hues; Unattributed its neutral.
  assertEquals(p.tones.claude, HARNESS_COLORS.claude);
  assertEquals(p.tones.unattr, FAMILY_COLORS.Unattributed);
  // Every name has a distinct key unless it shares the Other series. Keys
  // run in the page's order, named ones first, then Other.
  assertEquals(p.order, ["claude", "codex", "ollamapi", "pi", "cursor", "unattr", "u1", "other"]);
  // With all six named present, nothing is free: the seventh name is Other.
  const full = harnessPalette([...names.slice(0, 5), "DSF", "pensi-agent"]);
  assertEquals(full.keyOf("pensi-agent"), "other");
  assertEquals(full.order.includes("u1"), false);
  // Order is the page's own: the same names in another order swap the hue.
  const swapped = harnessPalette(["pensi-agent", ...names.slice(0, 5)]);
  assertEquals(swapped.tones[swapped.keyOf("pensi-agent")], HARNESS_COLORS.dsf);
  assertEquals(swapped.keyOf("pensi-agent"), "u1");
  // Deterministic: the same names give the same keys, tones and order.
  const again = harnessPalette(names);
  assertEquals([again.keys, again.tones, again.order], [p.keys, p.tones, p.order]);
});

Deno.test("the page's own harness list drives the palette; the same mapping feeds every data-h", () => {
  const t: Totals = {
    ...total,
    by_harness: { Claude: 3, "pensi-agent": 2, Cursor: 1 },
    ai_commits: 6,
    by_harness_model: { "pensi-agent (glm)": 2, "Claude (opus)": 3 },
    month_detail: {
      "2026-12": {
        commits: 6,
        ai: 6,
        lines: 10,
        ai_lines: 10,
        harness: { Claude: 3, "pensi-agent": 2, Cursor: 1 },
      },
    },
  };
  assertEquals(pageHarnesses(t), ["Claude", "pensi-agent", "Cursor"]);
  const h = renderHtml(t, {});
  // The unknown name took DSF's hue (free here), as key u1, everywhere.
  assertStringIncludes(h, "--h-u1:" + HARNESS_COLORS.dsf.light);
  assertStringIncludes(h, 'data-h="u1" data-t="2026-12 · pensi-agent: 2 commits (33%)"');
  assertStringIncludes(h, '<span class="lg" data-h="u1">');
  assertStringIncludes(h, '<span class="hname lg" data-h="u1">pensi-agent</span>');
  assertStringIncludes(
    h,
    '<div class="brow" data-h="u1" title="pensi-agent (glm): 2 commits, 33% of AI-assisted commits">',
  );
  assertStringIncludes(h, "[data-h=u1]{--hc:var(--h-u1)}");
  assertStringIncludes(h, ".hchart:has([data-h=u1]:is(:hover,:focus-visible)) [data-h=u1]");
  assertEquals(h.split('data-h="x"').length - 1, 0);
  // The share card's bar reads the same custom properties.
  const seg = shareCardData(t, new Date(2026, 11, 15));
  assertEquals(seg.segments.map((g) => g.color), ["--h-claude", "--h-u1", "--h-other"]);
});

// --- Accessibility ------------------------------------------------------------

/** The chart tooltip script: the first inline script after the tooltip element. */
const tipScript = html.slice(
  html.indexOf('<div id="htip"'),
  html.indexOf('<script type="application/json"'),
);

Deno.test("tab stops: segments, legend entries, heatmap cells and table cells are static content", () => {
  // Nothing with one of the chart classes carries a tabindex, and no table
  // cell does.
  const tagged = html.match(/<span\b[^>]*class="[^"]*\b(?:hseg|cseg|hc|lg)\b[^"]*"[^>]*>/g) ??
    [];
  assert(tagged.length > 10);
  for (const tag of tagged) assertEquals(/tabindex=/.test(tag), false, tag);
  for (const cell of html.match(/<td\b[^>]*>/g) ?? []) {
    assertEquals(/tabindex=/.test(cell), false, cell);
  }
  // The remaining tab stops are the two chart grids and the long repo name;
  // the switch, the toggle and the buttons are natively focusable.
  const stops = html.match(/<[a-z]+\b[^>]*tabindex="0"[^>]*>/g) ?? [];
  assertEquals(stops.length, 2);
  for (const stop of stops) {
    assert(
      /^<div class="cgrid view-[hf]" style="[^"]*" role="img" tabindex="0"/.test(stop) ||
        /^<span class="rn" tabindex="0"/.test(stop),
      stop,
    );
  }
});

Deno.test("each chart links to a data table with a caption and scoped headers", () => {
  assertStringIncludes(
    style,
    ".vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
  );
  const linked = [...html.matchAll(/aria-details="([a-z-]+)"/g)].map((m) => m[1]);
  assertEquals(linked, [
    "tbl-cols-h",
    "tbl-cols-f",
    "tbl-heat",
    "tbl-by-harness",
    "tbl-top-models",
  ]);
  const tables = html.match(
    /<details class="data"(?: data-view="[hf]")?><summary aria-label="[^"]+" title="[^"]+">Data table<\/summary><div class="vh"><table id="[a-z-]+">[\s\S]*?<\/table><\/div><\/details>/g,
  ) ?? [];
  assertEquals(tables.length, linked.length);
  for (const t of tables) {
    const id = t.match(/<table id="([a-z-]+)"/)?.[1];
    assert(linked.includes(id ?? ""), t.slice(0, 60));
    // A caption, column headers in the head, row headers opening each row,
    // never describedby, never focusable.
    assert(
      /<div class="vh"><table id="[a-z-]+"><caption>[^<]+<\/caption><thead><tr>(<th scope="col">[^<]*<\/th>)+<\/tr><\/thead>/
        .test(t),
      t.slice(0, 120),
    );
    assert((t.match(/<tr><th scope="row">/g) ?? []).length > 0, id);
    // Every body row opens with its row header; the head is the one other row.
    assertEquals(
      (t.match(/<tr>/g) ?? []).length,
      (t.match(/<tr><th scope="row">/g) ?? []).length + 1,
      id,
    );
    assert(!t.includes("tabindex"));
  }
  // Each chart container names its chart and window and points at its table.
  assertStringIncludes(
    html,
    'class="cgrid view-h" style="grid-template-columns:96px repeat(6,minmax(30px,1fr));min-width:300px" role="img" tabindex="0" aria-label="Commits per month by harness, Jul 2026 - Dec 2026" aria-details="tbl-cols-h"',
  );
  assertStringIncludes(
    html,
    'aria-label="Commits per month by model family, Jul 2026 - Dec 2026" aria-details="tbl-cols-f"',
  );
  assertStringIncludes(
    html,
    '<div class="hmap" role="img" aria-label="Commits per harness per month, Jul 2026 - Dec 2026" aria-details="tbl-heat">',
  );
  assertStringIncludes(
    html,
    '<div class="rank" role="img" aria-label="By harness (AI commits), all time Dec 2026" aria-details="tbl-by-harness">',
  );
  assert(!html.includes("aria-describedby"));
});

Deno.test("every data table opens from a visible, named summary in its own card", () => {
  // One disclosure per chart, each opened by a real summary whose name says
  // which chart's values it holds. The visible text is the same everywhere.
  const names: Record<string, string> = {
    "tbl-cols-h": "Commits per month by harness",
    "tbl-cols-f": "Commits per month by model family",
    "tbl-heat": "Commits per harness per month",
    "tbl-by-harness": "By harness (AI commits)",
    "tbl-top-models": "Top models (AI commits)",
  };
  const views: Record<string, string> = { "tbl-cols-h": "h", "tbl-cols-f": "f" };
  const blocks = html.match(
    /<details class="data"(?: data-view="[hf]")?><summary aria-label="[^"]+" title="[^"]+">Data table<\/summary><div class="vh"><table id="[a-z-]+">/g,
  ) ?? [];
  assertEquals(blocks.length, Object.keys(names).length);
  for (const b of blocks) {
    const id = b.match(/table id="([a-z-]+)"/)![1];
    const label = b.match(/aria-label="([^"]+)"/)![1];
    assertEquals(label, `Data table for ${names[id]}`, id);
    // The tooltip says the same, for a sighted user who hovers it.
    assertEquals(b.match(/title="([^"]+)"/)![1], label);
    // Both column tables are there; the view on show says which is drawn.
    assertEquals(b.match(/ data-view="([hf])"/)?.[1] ?? null, views[id] ?? null, id);
    // The disclosure sits in the same card, after the chart it mirrors.
    const card = html.slice(html.lastIndexOf('<div class="card', html.indexOf(b)), html.indexOf(b));
    assertStringIncludes(card, `aria-details="${id}"`);
  }
  // Closed by default, and never shut with an attribute or an inline style.
  assertEquals(html.match(/<details class="data"[^>]*\bopen\b/g), null);
  for (const d of html.match(/<details class="data"[\s\S]*?<\/details>/g) ?? []) {
    assert(!/\bhidden\b|display:\s*none/.test(d), d.slice(0, 80));
  }
  // Closed: the clip style stays. Open: an ordinary table, free to scroll
  // sideways inside the card. The one rule that hides a disclosure hides the
  // column table whose view is off, exactly as it hides that view's chart.
  assertStringIncludes(
    style,
    ".data[open]>.vh{position:static;width:auto;height:auto;max-width:100%;margin-top:8px;overflow:auto;clip-path:none;white-space:normal}",
  );
  assertStringIncludes(style, ".data[open] table{min-width:520px}");
  const hiding = style.match(/[^{}]+\{[^{}]*display:none[^{}]*\}/g) ?? [];
  assertEquals(
    hiding.filter((r) => /\.data|\.vh|details/.test(r)).map((r) => r.split("{")[0].trim()),
    [
      ".hchart:has(#v-family:checked) .data[data-view=h],.hchart:has(#v-harness:checked) .data[data-view=f]",
    ],
  );
  // The summary is a visible control of at least 24 px, right-aligned in a
  // row that keeps an open table inside the card, and shows a focus ring.
  const summaryRule = style.match(/\.data>summary\{[^}]*\}/)![0];
  assertStringIncludes(
    summaryRule,
    ".data>summary{width:fit-content;margin:0 0 0 auto;padding:4px 10px;min-height:24px;",
  );
  // The browser's own disclosure marker stays: it announces the state.
  assert(!/display:|list-style/.test(summaryRule));
  for (
    const rule of style.match(/[^{}]+\{[^{}]*list-style:none[^{}]*\}/g) ?? []
  ) {
    assert(!/summary/.test(rule.split("{")[0]), rule);
  }
  assertStringIncludes(
    style,
    ".data>summary:focus-visible{outline:2px solid var(--ink);outline-offset:1px}",
  );
  assertStringIncludes(style, ".drow{display:flex;flex-wrap:wrap;justify-content:flex-end;");
  assertStringIncludes(style, ".drow>.data{min-width:0}");
  // Each chart card holds one row of disclosures; nothing else does.
  assertEquals(html.split('<div class="drow">').length - 1, 3);
  // The copy-image export leaves the disclosures out, open or closed.
  assertStringIncludes(
    widgetScript,
    'traceCard(card,{skip:".hh,h2,.wbtn,.note,details,.vh,.data,.drow"})',
  );
});

Deno.test("every hovered chart value is in its hidden table", () => {
  const table = (id: string): string =>
    html.slice(
      html.indexOf(`<table id="${id}"`),
      html.indexOf("</table>", html.indexOf(`<table id="${id}"`)),
    );
  const row = (t: string, name: string): string[] =>
    [...(t.match(new RegExp(`<tr><th scope="row">${name}</th>(.*?)</tr>`)) ?? [])[1].matchAll(
      /<td>([^<]*)<\/td>/g,
    )].map((m) => m[1]);
  // Heatmap: each harness row's cells are the counts its cells' tooltips show.
  const heat = table("tbl-heat");
  assertEquals(row(heat, "Claude"), ["0", "0", "0", "0", "0", "5"]);
  assertEquals(row(heat, "Unattributed"), ["0", "0", "0", "0", "0", "5"]);
  const cells = [...cardOf(html).matchAll(/class="hc b\d" data-h="claude" data-t="([^"]*)"/g)].map((
    m,
  ) => m[1]);
  assertEquals(cells.length, 6);
  assertEquals(cells.map((c) => c.replace(/.*: (\d+) commits?/, "$1")), row(heat, "Claude"));
  // Columns: the month row carries the total, the AI share and each series.
  const cols = table("tbl-cols-h");
  assertStringIncludes(
    cols,
    '<tr><th scope="row">Dec 2026 (so far)</th><td>10</td><td>5 (50%)</td><td>5</td><td>5</td></tr>',
  );
  assertStringIncludes(
    cols,
    '<tr><th scope="row">Jul 2026</th><td>0</td><td>0</td><td>0</td><td>0</td></tr>',
  );
  assertStringIncludes(
    table("tbl-cols-f"),
    '<th scope="col">Month</th><th scope="col">Commits</th><th scope="col">AI-assisted</th><th scope="col">Anthropic</th><th scope="col">Unattributed</th>',
  );
  // Ranked cards: the share a row only shows on hover is a table cell.
  assertStringIncludes(
    table("tbl-by-harness"),
    '<thead><tr><th scope="col">Harness</th><th scope="col">Commits</th><th scope="col">Share</th></tr></thead><tbody><tr><th scope="row">Claude</th><td>5</td><td>100% of AI-assisted commits</td></tr>',
  );
  assertStringIncludes(
    table("tbl-top-models"),
    '<tr><th scope="row">Claude (opus 5.5)</th><td>5</td><td>100% of AI-assisted commits</td></tr>',
  );
});

Deno.test("the view switch is a fieldset with a hidden legend; its radios stay in the layout over their chips", () => {
  assertStringIncludes(
    html,
    '<fieldset class="views"><legend class="vh">Stack by</legend><span class="chip"><input type="radio" name="cview" id="v-harness" checked><label for="v-harness">By harness</label></span><span class="chip"><input type="radio" name="cview" id="v-family"><label for="v-family">By model family</label></span></fieldset>',
  );
  // The input is never hidden: it is laid over its chip, transparent, so
  // touch and focus land on the real radio. The chip is at least 24 px.
  assertStringIncludes(
    style,
    ".views input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}",
  );
  assertStringIncludes(
    style,
    ".chip{position:relative;display:inline-flex;align-items:center;min-width:24px;min-height:24px}",
  );
  assertStringIncludes(style, ".views label{");
  assertStringIncludes(style, "min-height:24px}");
  assert(!/\.views input\{[^}]*?(display:none|visibility:hidden)/.test(style));
  // A visible focus ring on the chip when its radio is focus-visible.
  assertStringIncludes(
    style,
    ".views input:focus-visible+label{outline:2px solid var(--ink);outline-offset:1px}",
  );
});

Deno.test("copy buttons name what they copy and report into a status region outside any button", () => {
  const buttons = html.match(/<button\b[^>]*>/g) ?? [];
  assertEquals(buttons.length, 7);
  for (const b of buttons) {
    assert(/^<button [^>]*type="button"/.test(b), b);
    const label = b.match(/aria-label="([^"]*)"/)?.[1] ?? "";
    assert(label.startsWith("Copy "), b);
    assert(label.endsWith(" as an image"), b);
    assert(b.includes(`title="${label}"`), b);
  }
  // The target is at least 24 by 24 CSS px.
  assertStringIncludes(
    style,
    ".wbtn{position:absolute;right:0;top:50%;transform:translateY(-50%);width:28px;height:28px;",
  );
  assertStringIncludes(style, ".sharebtn{position:absolute;top:0;right:0;width:28px;height:28px;");
  // Shown on focus and on hover of the header row, and on focus-within.
  assertStringIncludes(style, ".wcv .wbtn:focus-visible{opacity:1;pointer-events:auto");
  assertStringIncludes(style, ".wcv:has(>.hh:focus-within) .wbtn{opacity:1;pointer-events:auto");
  assertStringIncludes(
    style,
    ".mast:hover .sharebtn,.sharebtn:focus-visible{opacity:1;pointer-events:auto}",
  );
  // The live regions sit outside every button: nothing is open where they
  // appear, and the shared one closes the body.
  for (
    const m of html.matchAll(
      /<span id="(?:wmsg|sharemsg)"[^>]*role="status" aria-live="polite"><\/span>/g,
    )
  ) {
    const before = html.slice(0, m.index);
    assertEquals(
      (before.match(/<button\b/g) ?? []).length - (before.match(/<\/button>/g) ?? []).length,
      0,
    );
  }
  assertStringIncludes(
    html,
    "</main>" + '<span id="wmsg" role="status" aria-live="polite"></span>',
  );
  // The script fills it after a click.
  assertStringIncludes(widgetScript, 'm=d.getElementById("wmsg")');
  assertStringIncludes(widgetScript, '"Chart image copied. Paste it anywhere."');
});

Deno.test("the chart tooltip shows on keyboard focus and closes on Escape and scroll", () => {
  assert(tipScript.startsWith('<div id="htip" popover="manual" role="tooltip"></div>'));
  assertStringIncludes(tipScript, 'e.target.closest("[data-t]")');
  // One focusable wrapper per chart carries the tooltip text the script
  // reads on focusin: the window's total and AI count.
  assertStringIncludes(
    html,
    'data-t="By harness, Jul 2026 - Dec 2026: 10 commits, 5 AI-assisted (50%)"',
  );
  assertStringIncludes(
    html,
    'data-t="By model family, Jul 2026 - Dec 2026: 10 commits, 5 AI-assisted (50%)"',
  );
  assertStringIncludes(tipScript, 'document.addEventListener("focusin"');
  assertStringIncludes(
    tipScript,
    'document.addEventListener("keydown",e=>{if(e.key==="Escape")off()})',
  );
  assertStringIncludes(tipScript, 'addEventListener("scroll",off,{capture:true,passive:true})');
  assertStringIncludes(
    style,
    ".cgrid:focus-visible{outline:2px solid var(--ink);outline-offset:4px}",
  );
  new Function(tipScript.slice(tipScript.indexOf("<script>") + 8, tipScript.indexOf("</script>")));
});

Deno.test("motion stays behind prefers-reduced-motion; forced colors outline the chart marks", () => {
  const at = style.indexOf("@media (prefers-reduced-motion:no-preference)");
  const motion = style.slice(at, style.indexOf("\n", at));
  assertEquals(motion.match(/\{transition:/g)?.length, 4);
  assert(!/transition:/.test(style.replaceAll(motion, "")));
  assertStringIncludes(
    style,
    "@media (forced-colors:active){.hseg,.cseg,.hc{border:1px solid CanvasText}}",
  );
});

Deno.test("the Month by month table covers exactly the chart's window", () => {
  const win = (id: string): string => {
    const at = html.indexOf(`id="${id}"`);
    return html.slice(at).match(/<span class="win">([^<]*)<\/span>/)?.[1] ?? "";
  };
  assertEquals(win("wt-month-by-month"), win("wt-commits-by-month"));
});

Deno.test("ranked cards scale to the leader even when Unattributed dwarfs it", () => {
  const t: Totals = { ...total, commits: 895, ai_commits: 50, by_harness: { Claude: 50 } };
  const h = harnessCard(renderHtml(t, {}));
  assertStringIncludes(
    h,
    '<span class="blabel">Claude</span><span class="btrack"><span class="bar" style="width:100.0%"></span></span><span class="bval">50</span>',
  );
  assertStringIncludes(
    h,
    '<span class="blabel">Unattributed</span><span class="btrack"><span class="bar" style="width:100.0%"></span></span><span class="bval">845</span>',
  );
});

Deno.test("ranked cards order rows by count whatever order the counters came in", () => {
  const t: Totals = { ...total, ai_commits: 60, by_harness: { Cursor: 10, Claude: 50 } };
  const h = harnessCard(renderHtml(t, {}));
  assertEquals(rowNames(h), ["Claude", "Cursor"]);
  assertStringIncludes(
    h,
    '<span class="blabel">Claude</span><span class="btrack"><span class="bar" style="width:100.0%"></span></span><span class="bval">50</span>',
  );
  assertStringIncludes(
    h,
    '<span class="blabel">Cursor</span><span class="btrack"><span class="bar" style="width:20.0%"></span></span><span class="bval">10</span>',
  );
  // The hidden table reads in the same order.
  const table = h.slice(h.indexOf('<table id="tbl-by-harness"'));
  assert(table.indexOf("Claude</th>") < table.indexOf("Cursor</th>"));
});

Deno.test("Top models fold by harness: a model of a harness in the By harness Other row joins Other", () => {
  // Seven harnesses. The seventh (Gemini CLI, 4 commits in one model) folds
  // into Other in By harness. The six above it split across small models, so
  // by the old rule (model rank) the Gemini model led the card; under the
  // harness fold it belongs to Other, whatever its rank.
  const seven = {
    Claude: 6,
    Codex: 6,
    "Ollama/PI": 6,
    PI: 5,
    Cursor: 5,
    DSF: 5,
    "Gemini CLI": 4,
  };
  const models = {
    "Claude (opus 5.5)": 3,
    "Claude (sonnet 4.5)": 3,
    "Codex (gpt-6.2 astra)": 3,
    "Codex (gpt-5)": 3,
    "Ollama/PI (glm-5.4)": 3,
    "Ollama/PI (glm-5.3)": 3,
    "PI (glm-5.4)": 3,
    "PI (pi-2)": 2,
    "Cursor (unknown model)": 3,
    "Cursor (c-2)": 2,
    "DSF (unknown model)": 3,
    "DSF (dsf-2)": 2,
    "Gemini CLI (gemini 3)": 4,
  };
  const t: Totals = {
    ...total,
    commits: 137,
    by_harness: seven,
    by_harness_model: models,
    ai_commits: 37,
  };
  const h = renderHtml(t, {});
  // By harness folds the sixth and seventh, as before.
  const harness = harnessCard(h);
  assertEquals(rowNames(harness), [
    "Claude",
    "Codex",
    "Ollama/PI",
    "PI",
    "Cursor",
    "Other (2 harnesses)",
    "Unattributed",
  ]);
  const top = h.slice(h.indexOf("wt-top-models"), h.indexOf("wt-by-repo"));
  // The Gemini model is in Other although the old rule would have ranked it
  // first; so is every model of DSF, the other folded harness.
  assertEquals(rowNames(top), [
    "Claude (opus 5.5)",
    "Claude (sonnet 4.5)",
    "Codex (gpt-6.2 astra)",
    "Codex (gpt-5)",
    "Ollama/PI (glm-5.4)",
    "Other (8 models)",
  ]);
  assert(!top.includes('<span class="blabel">Gemini CLI'));
  assert(!top.includes('<span class="blabel">DSF'));
  // The folded names go in the title, largest first; the row holds their sum.
  assertStringIncludes(
    top,
    '<div class="brow" data-h="other" title="Other, Gemini CLI (gemini 3) 4 · Ollama/PI (glm-5.3) 3 · PI (glm-5.4) 3 · Cursor (unknown model) 3 · DSF (unknown model) 3 · PI (pi-2) 2 · Cursor (c-2) 2 · DSF (dsf-2) 2: 22 commits, 59% of AI-assisted commits"><span class="blabel">Other (8 models)</span><span class="btrack"><span class="bar2" style="width:100.0%"></span></span><span class="bval">22</span></div>',
  );
  // The sums agree: every model counts once, in the rows and in the hidden table.
  const counts = [...top.matchAll(/<span class="bval">([\d,]+)<\/span>/g)].map((m) => Number(m[1]));
  assertEquals(counts, [3, 3, 3, 3, 3, 22]);
  assertEquals(counts.reduce((a, b) => a + b, 0), 37);
  assertStringIncludes(
    top,
    '<tr><th scope="row">Other (8 models)</th><td>22</td><td>59% of AI-assisted commits</td></tr>',
  );
  assertEquals(top.match(/<tr>/g)?.length, 6 + 1);
  // With six or fewer harnesses named there is no Other row: the same six
  // harnesses, one model each, keep every row.
  const six = { Claude: 6, Codex: 6, "Ollama/PI": 6, PI: 5, Cursor: 5, DSF: 5 };
  const sixModels = {
    "Claude (opus 5.5)": 6,
    "Codex (gpt-6.2 astra)": 6,
    "Ollama/PI (glm-5.4)": 6,
    "PI (glm-5.4)": 5,
    "Cursor (unknown model)": 5,
    "DSF (unknown model)": 5,
  };
  const few = renderHtml({ ...t, by_harness: six, by_harness_model: sixModels }, {});
  const fewTop = few.slice(few.indexOf("wt-top-models"), few.indexOf("wt-by-repo"));
  assertEquals(rowNames(fewTop), [
    "Claude (opus 5.5)",
    "Codex (gpt-6.2 astra)",
    "Ollama/PI (glm-5.4)",
    "PI (glm-5.4)",
    "Cursor (unknown model)",
    "DSF (unknown model)",
  ]);
  assert(!fewTop.includes("Other ("));
  // Unattributed stays apart, and a harness fold never reaches it.
  assert(!rowNames(top).includes("Unattributed"));
});

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@^1";
import { renderHtml, shareCardData } from "../src/render.ts";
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
  // Runner-up within 3 points is named; the tooltip lists the top three.
  const two = renderHtml({
    ...total,
    ai_commits: 839,
    by_harness: { Claude: 189, Codex: 170, Cursor: 480 },
  }, {});
  assertStringIncludes(
    two,
    '<div class="tile" title="Claude 189 · Codex 170 · Cursor 480"><div class="k">Claude</div><div class="kl">189 of 839 AI-assisted commits, Codex 170</div></div>',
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

Deno.test("legend classes", () => {
  assertStringIncludes(html, 'class="sw f-Unattributed"');
  assertStringIncludes(html, 'class="sw f-Openweight"');
});

Deno.test("month chart column", () => {
  // The fixture month is partial only while the real calendar month matches.
  assert(/title="2026-12: 10 commits, 50% AI-assisted(, so far)?"/.test(html));
  assertStringIncludes(
    html,
    '<div class="clab">26/12</div><div class="cpct">50%</div>',
  );
  assertStringIncludes(html, "AI by commits");
  assertStringIncludes(html, "2026-12 · Anthropic: 5 commits");
  assert(/<td>Dec 2026 ?(<em class="sofar">so far<\/em>)?<\/td>/.test(html));
  assertEq(html.split('<div class="col').length - 1, 6);
});

Deno.test("chart window anchors to the data; empty months read a dash, never n/a", () => {
  // Fixture has data only in 2026-12: the window must start near the data,
  // with minimum-width padding, and zero months must not claim "0% AI".
  assertStringIncludes(html, '<div class="cpct">–</div>');
  assertStringIncludes(html, 'title="2026-07: no commits"');
  assertStringIncludes(html, 'title="2026-11: no commits"');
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
  assertEq(h.split('<div class="col').length - 1, 12);
  assertEq(h.split('<div class="hcol').length - 1, 12);
  // Oldest on the left, newest on the right.
  assert(h.indexOf('<div class="clab">26/01</div>') < h.indexOf('<div class="clab">26/12</div>'));
  assert(!h.includes('<div class="clab">25/12</div>'));
});

Deno.test("month chart pct uses month_detail, not the by_month family sum", () => {
  // Real pipeline shape: by_month carries only AI family counts, never an
  // Unattributed key. Regression: sum(by_month) == ai would show "100%" always.
  const realistic: Totals = {
    ...total,
    by_month: { "2026-12": { Anthropic: 5 } },
  };
  const h = renderHtml(realistic, { plain: mk(2, 1) });
  assertStringIncludes(h, '<div class="cpct">50%</div>');
  assert(!h.includes('<div class="cpct">100%</div>'));
});

Deno.test("repo table escapes names and sorts by commits", () => {
  assertStringIncludes(html, "<td>a&amp;b&lt;c</td>");
  assert(html.indexOf("a&amp;b") < html.indexOf("<td>plain</td>"));
});

Deno.test("harness card: title, window label, legend counts, columns, data-h", () => {
  assertStringIncludes(
    html,
    '<div class="hh"><h2 aria-labelledby="wt-harness-by-month"><span id="wt-harness-by-month">Harness usage per month</span></h2><label class="tgl"><input type="checkbox" id="hshare"><span class="tk"></span>Show as share of month</label><span class="win">Jul 2026 - Dec 2026</span><button type="button" class="wbtn" hidden aria-label="Copy image of Harness usage per month',
  );
  assertStringIncludes(html, 'aria-label="Harness usage per month, stacked columns"');
  assertStringIncludes(html, '<span class="lg" data-h="claude" tabindex="0">');
  // Window counts: the legend sums to the columns (5 AI + 5 without a line).
  assertStringIncludes(html, "Claude <em>5</em>");
  assertStringIncludes(html, "Unattributed <em>5</em>");
  assertStringIncludes(html, 'data-h="unattr"');
  assertStringIncludes(html, "2026-12 · Claude: 5 commits (50%)");
  assertEq(html.split('<div class="hcol').length - 1, 6);
  assertStringIncludes(html, "2026-11: 0 commits");
  assertStringIncludes(
    html,
    'style="grid-template-columns:96px repeat(6,minmax(14px,1fr))"',
  );
  assert(html.indexOf("Harness usage per month") < html.indexOf("wt-month-by-month"));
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
  assert(
    html.indexOf('<div class="clab">26/07</div>') < html.indexOf('<div class="clab">26/12</div>'),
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
  assertEq(html.split('<span class="win">').length - 1, 7);
});

Deno.test("no commits: dashes, never 0, 0% or n/a", () => {
  const z = renderHtml({
    ...mk(0, 0),
    repos: 0,
    ai_pct: NaN,
    lines: 0,
    ai_lines: 0,
    ai_lines_pct: NaN,
    by_harness: {},
    by_month: {},
    month_detail: {},
  }, {});
  // Lead figure and every tile read a dash; neither lead line is drawn.
  assert(
    /<div class="card lead" title="[^"]*: no commits\. 12 months before: no commits\."><div class="kl">AI-assisted by commits, [^<]+<\/div><div class="k">–<\/div><\/div>/
      .test(
        z,
      ),
  );
  assertStringIncludes(
    z,
    '<div class="scap">All time, Dec 2026</div><div class="tiles"><div class="tile"><div class="k">–</div></div><div class="tile"><div class="k">–</div></div><div class="tile"><div class="k">–</div></div></div></div>',
  );
  assertEquals(z.split('class="ld"').length - 1, 0);
  assertEquals(z.split('class="la"').length - 1, 0);
  assert(!z.includes('class="k">0%'));
  assert(!z.includes('<div class="k">0</div>'));
  assert(!z.includes("0 lines changed"));
  assert(!z.includes("across 0 repos"));
  assert(!z.includes("n/a"));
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
    '<div class="col partial"><div class="cbar" title="' +
      `${key}: 10 commits, 50% AI-assisted, so far` + '">',
  );
  assertStringIncludes(
    h,
    '<div class="hcol partial"><div class="hbar" data-t="' + `${key}: 10 commits, so far` + '">',
  );
  assertStringIncludes(h, 'class="sofar">so far</em></td>');
  assert(!h.includes('title="2026-05: no commits, so far"'));
});

Deno.test("singular commit wording", () => {
  const t1: Totals = { ...mk(1, 1), repos: 1 };
  const h1 = renderHtml(t1, { plain: mk(1, 1) });
  assert(/title="2026-12: 1 commit, 100% AI-assisted(, so far)?"/.test(h1));
  assert(/2026-12: 1 commit(, so far)?"/.test(h1));
  assertStringIncludes(h1, "2026-12 · Claude: 1 commit (100%)");
});

Deno.test("bars carry their harness color; small shares read <1%", () => {
  assertStringIncludes(html, '<div class="brow" data-h="claude">');
  assertStringIncludes(html, "background:var(--hc,var(--anthropic))");
  const t3: Totals = { ...total, by_harness: { Claude: 1 }, ai_commits: 300 };
  const h3 = renderHtml(t3, { plain: mk(2, 1) });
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
  assertStringIncludes(html, "Unattributed means no line");
  assertStringIncludes(html, "The utility never guesses");
  assert(!html.includes("How to read it"));
  assert(!html.includes("inferr"));
  assert(!/non-AI|No AI/i.test(html));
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
  const defs = html.slice(html.indexOf("<details"), html.indexOf("</details>"));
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
  assert(html.indexOf("</details>") > html.indexOf("wt-by-repo"));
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

const WIDGETS: [string, string][] = [
  ["Commits per month by model family", "family-by-month"],
  ["Harness usage per month", "harness-by-month"],
  ["Month by month", "month-by-month"],
  ["Model family share: commits vs lines changed", "family-share"],
  ["By harness (AI commits)", "by-harness"],
  ["Top models (AI commits)", "top-models"],
  ["By repo", "by-repo"],
];
const widgetScript = html.split("<script>").at(-1) ?? "";
const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));

Deno.test("exactly the seven widget cards carry the widget marker", () => {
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
  assertEquals(html.split('class="wbtn"').length - 1, 7);
  for (const [heading, file] of WIDGETS) {
    const label = `Copy image of ${heading}`;
    // The button is the LAST child of the card's header row; in the harness
    // card the share toggle sits between the title and the button.
    const mid = file === "harness-by-month"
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
  assert(widgetScript.includes('skip:".hh,h2,.wbtn,.note,details"'));
  // Revealed from the heading row only, never on plot hover.
  assertStringIncludes(
    style,
    ".wcv:has(>.hh:hover) .wbtn{opacity:1;pointer-events:auto;transition-delay:.15s}",
  );
  assert(!style.includes(".wcv:hover .wbtn"));
});

Deno.test("shared widget status bubble starts empty", () => {
  assertStringIncludes(html, '<p id="wmsg" role="status" aria-live="polite"></p>');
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
      'traceCard(card,{skip:".hh,h2,.wbtn,.note,details"})',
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
  const hatch = "repeating-linear-gradient(135deg,var(--unknown) 0 3px,transparent 3px 6px)";
  assert(!style.replaceAll(hatch, "").includes("gradient("));
});

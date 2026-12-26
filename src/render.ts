import { CARD, FAMILY_COLORS, freeHarnessHues, HARNESS_COLORS } from "./palette.ts";
import type { Tone } from "./palette.ts";
import { BULK_FILE_LINES } from "./types.ts";
import type { Summary, Totals } from "./types.ts";

/**
 * Python-style `format(x, f".{digits}f"`): round-half-even on the exact
 * binary value (JS toFixed rounds exact ties up). Non-negative inputs only.
 */
export function fixed(x: number, digits: number): string {
  const rounded = x.toFixed(digits);
  const full = x.toFixed(60);
  const [intPart, frac] = full.split(".");
  const tail = frac.slice(digits);
  if (/^50*$/.test(tail)) {
    const kept = digits === 0 ? intPart : `${intPart}.${frac.slice(0, digits)}`;
    const last = Number(kept[kept.length - 1]);
    return last % 2 === 0 ? kept : rounded;
  }
  return rounded;
}

/** Python `format(n, ",")` for integers. */
export function group(n: number): string {
  return n.toLocaleString("en-US");
}

/** Python `format(x, ",.0f")`. */
export function groupFixed0(x: number): string {
  return group(Number(fixed(x, 0)));
}

export const FAM_ORDER: readonly string[] = [
  "Anthropic",
  "OpenAI",
  "Open-weight",
  "Google",
  "Unknown",
  "Unattributed",
];

const MONTHS = [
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
];

/** Python `html.escape(s, quote=True)`. */
function esc(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

const famClass = (f: string): string => f.replace(/[^A-Za-z]/g, "");
const pad2 = (n: number): string => String(n).padStart(2, "0");
/** Share under 1% reads "<1%". No base reads a dash, never "0%". */
const pc = (n: number, d: number): string =>
  n && d ? (100 * n / d < 1 ? "<1%" : `${fixed(100 * n / d, 0)}%`) : d ? "0%" : "–";
/** Empty string for singular nouns: commit/commits. */
const s = (n: number): string => (n === 1 ? "" : "s");

/** One row of a ranked card. */
interface RankRow {
  name: string;
  /** Colour key (data-h). */
  key: string;
  count: number;
  /** The row's share as text, for its tooltip and its hidden table cell. */
  share: string;
  /** Tooltip: the row's share, which the row itself does not print. */
  tip: string;
}

/** Count entries largest first, ties in the given order. Ranking never
 * depends on how the counters were built. */
function byCountDesc(d: Record<string, number>): [string, number][] {
  return Object.entries(d).sort((a, b) => b[1] - a[1]);
}

const commits = (n: number): string => `${group(n)} commit${s(n)}`;

/** The visually hidden style: one pixel, clipped, out of the tab order. */
const VH =
  "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";

/** A chart's data table, inside a native disclosure in its card (see
 * `dataTables`). Closed, the table keeps the visually hidden style and
 * stays in the accessibility tree, and a reader reaches it through
 * `aria-details` on the chart it mirrors; a closed `<details>` keeps its
 * content in the tree, so nothing here uses `display:none` or the `hidden`
 * attribute. Open, the page's style shows it as an ordinary table. The
 * summary is the one control a sighted keyboard user needs to read every
 * chart value; its name says which chart the table holds, since one card
 * can carry more than one. */
function dataTable(
  id: string,
  caption: string,
  name: string,
  head: readonly string[],
  rows: readonly string[],
  view = "",
): string {
  const label = esc(`Data table for ${name}`);
  return `<details class="data"${
    view ? ` data-view="${view}"` : ""
  }><summary aria-label="${label}" title="${label}">Data table</summary><div class="vh"><table id="${id}"><caption>${
    esc(caption)
  }</caption><thead><tr>${
    head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")
  }</tr></thead><tbody>${
    rows.map((r) => `<tr>${r}</tr>`).join("")
  }</tbody></table></div></details>`;
}

/** A card's data table disclosures in one row: right-aligned on one line
 * while closed; an open table takes the whole row under them. */
function dataTables(tables: readonly string[]): string {
  return `<div class="drow">${tables.join("")}</div>`;
}
const thRow = (label: string): string => `<th scope="row">${esc(label)}</th>`;

/** The names a ranked list draws, largest first: every name with a
 * count, Unattributed apart. */
function rankNames(d: Record<string, number>): [string, number][] {
  return byCountDesc(d).filter(([k, v]) => k !== UNATTR && v > 0);
}

/** A ranked list as card rows. Up to six names keep a row; past six the top
 * five stay and every further name joins one grey "Other (N ...)" row with
 * their sum, named in its tooltip. A name the caller folds (`forced`) joins
 * that row whatever its rank, so two cards can agree on what Other holds.
 * Unattributed is not a name in the list (the caller adds it as its own
 * row) and never counts toward the six. */
function rankRows(
  d: Record<string, number>,
  unit: string,
  denom: number,
  keyOf: (name: string) => string,
  forced: (name: string) => boolean = () => false,
): RankRow[] {
  const named = rankNames(d);
  const ranked = named.filter(([n]) => !forced(n));
  const kept = ranked.length > 6 ? ranked.slice(0, 5) : ranked;
  const shareOf = (n: number): string => `${pc(n, denom)} of AI-assisted commits`;
  const rows: RankRow[] = kept.map(([name, count]) => ({
    name,
    key: keyOf(name),
    count,
    share: shareOf(count),
    tip: `${name}: ${commits(count)}, ${shareOf(count)}`,
  }));
  const tail = [...ranked.slice(kept.length), ...named.filter(([n]) => forced(n))]
    .sort((a, b) => b[1] - a[1]);
  if (tail.length) {
    const count = tail.reduce((a, [, v]) => a + v, 0);
    const members = tail.map(([n, v]) => `${n} ${group(v)}`).join(" · ");
    rows.push({
      name: `Other (${tail.length} ${unit})`,
      key: "other",
      count,
      share: shareOf(count),
      tip: `Other, ${members}: ${commits(count)}, ${shareOf(count)}`,
    });
  }
  return rows;
}

/** Ranked rows: name, a track scaled to the card's largest value (the top
 * row fills it) and the count. The share is in the row's tooltip. */
function rankedRows(rows: RankRow[], cls: string): string {
  const top = Math.max(1, ...rows.filter((r) => r.key !== "unattr").map((r) => r.count));
  return rows.map((r) =>
    `<div class="brow" data-h="${r.key}" title="${esc(r.tip)}">` +
    `<span class="blabel">${esc(r.name)}</span>` +
    `<span class="btrack"><span class="${cls}" style="width:${
      fixed(Math.min(100, 100 * r.count / top), 1)
    }%"></span></span>` +
    `<span class="bval">${group(r.count)}</span></div>`
  ).join("");
}

/** A ranked card's chart: the rows inside one image role named for the
 * card and its window, linked to a data table carrying every count and
 * share the rows show or hover. */
function rankedChart(
  rows: RankRow[],
  cls: string,
  name: string,
  label: string,
  id: string,
  noun: string,
): string {
  return `<div class="rank" role="img" aria-label="${esc(label)}" aria-details="${id}">${
    rankedRows(rows, cls)
  }</div>${
    dataTables([
      dataTable(
        id,
        label,
        name,
        [noun, "Commits", "Share"],
        rows.map((r) => `${thRow(r.name)}<td>${group(r.count)}</td><td>${esc(r.share)}</td>`),
      ),
    ])
  }`;
}

function stack(d: Record<string, number>, denom: number): string {
  const segs = denom
    ? FAM_ORDER.filter((f) => d[f]).map((f) => {
      const v = d[f] ?? 0;
      return `<span class="seg f-${famClass(f)}" style="width:${
        fixed(100 * v / denom, 2)
      }%" title="${f}: ${group(v)} (${pc(v, denom)})"></span>`;
    }).join("")
    : "";
  return `<div class="stack">${segs}</div>`;
}

export interface ShareSegment {
  label: string;
  pct: string;
  width: number;
  color: string;
}

/** Remote-page chrome. The page shows the mode badge and the footnote
 * always; the caveat line only when a sync could not finish. */
export interface RemoteChrome {
  shortfall?: string;
}

/** Everything the share card draws, as plain data. */
export interface ShareCard {
  brand: string;
  hero: string;
  heroLabel: string;
  scale: string;
  topLine: string;
  linesLine: string;
  segments: ShareSegment[];
  footer: string;
  alt: string;
}

/** "Dec 2026", "Mar to Dec 2026" or "Mar 2025 to Dec 2026". */
function monthRange(keys: string[], generatedAt: Date): string {
  const name = (k: string): string => MONTHS[Number(k.slice(5, 7)) - 1] ?? k;
  const sorted = [...keys].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return `${MONTHS[generatedAt.getMonth()]} ${generatedAt.getFullYear()}`;
  if (first === last) return `${name(first)} ${first.slice(0, 4)}`;
  if (first.slice(0, 4) === last.slice(0, 4)) {
    return `${name(first)} to ${name(last)} ${last.slice(0, 4)}`;
  }
  return `${name(first)} ${first.slice(0, 4)} to ${name(last)} ${last.slice(0, 4)}`;
}

/** Pure data behind the share card (no DOM). The scope is not drawn; the card stays generic. */
export function shareCardData(total: Totals, generatedAt: Date): ShareCard {
  const palette = harnessPalette(pageHarnesses(total));
  const commits = total.commits;
  const pctOf = Number.isFinite(total.ai_pct) ? total.ai_pct : 0;
  const hero = commits > 0 ? `${fixed(pctOf, 0)}%` : "–";
  const heroLabel = "AI-assisted, by commits";
  // A weak scale line undermines the hero: show repos only when both numbers carry weight.
  // With no commits there is no scale to draw: empty, never "0 commits".
  const weak = commits < 10 || total.repos < 2;
  const scale = commits <= 0 ? "" : `${group(commits)} commit${s(commits)}` +
    (weak ? "" : ` · ${group(total.repos)} repos`);
  const ranked = byCountDesc(total.by_harness).filter(([h, v]) => h !== UNATTR && v > 0);
  const topLine = ranked.length && total.ai_commits > 0
    ? `Top harness: ${ranked[0][0]}`
    : "No AI-assisted commits yet";
  const linesPct = Number.isFinite(total.ai_lines_pct) ? total.ai_lines_pct : 0;
  const linesLine = total.lines > 0
    ? `${group(total.lines)} line${s(total.lines)} changed, ${fixed(linesPct, 0)}% AI-assisted`
    : "–";
  const segments: ShareSegment[] = [];
  if (commits > 0) {
    const add = (label: string, v: number, color: string): void => {
      if (v > 0) {
        segments.push({ label, pct: pc(v, commits), width: 100 * v / commits, color });
      }
    };
    const [a, b] = ranked;
    if (a) add(a[0], a[1], `--h-${palette.keyOf(a[0])}`);
    if (b) add(b[0], b[1], `--h-${palette.keyOf(b[0])}`);
    add(
      "Other",
      Math.max(0, total.ai_commits - (a?.[1] ?? 0) - (b?.[1] ?? 0)),
      `--h-${OTHER_KEY}`,
    );
  }
  const alt = `Share card. ${
    [`${hero} ${heroLabel}`, scale, topLine, linesLine].filter((t) => t && t !== "–").join(". ")
  }.`;
  return {
    brand: "GITSTATS",
    hero,
    heroLabel,
    scale,
    topLine,
    linesLine,
    segments,
    footer: `${monthRange(Object.keys(total.month_detail), generatedAt)} · gitstats`,
    alt,
  };
}

const COPY_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>';

/** Hover-revealed button that copies its chart card as an image (see WIDGET_SCRIPT). */
function widgetButton(heading: string, file: string, range: string): string {
  const label = esc(`Copy ${heading} as an image`);
  return `<button type="button" class="wbtn" hidden aria-label="${label}" title="${label}" data-file="ai-contribution-${file}.png" data-head="${
    esc(heading)
  }" data-range="${esc(range)}">${COPY_ICON}</button>`;
}

/** Heading of a chart card. aria-labelledby keeps the copy button's label
 * out of the heading's accessible name. */
function widgetHead(heading: string, file: string): string {
  return `<h2 aria-labelledby="wt-${file}"><span id="wt-${file}">${esc(heading)}</span></h2>`;
}

/** The window a card covers, at the right end of its heading row. */
function windowLabel(range: string): string {
  return range ? `<span class="win">${esc(range)}</span>` : "";
}

/** Header row of a chart card: title on the left, its window, then the copy
 * button pinned to the row's far right (revealed on hover). The button is
 * out of flow, so it can never shift the title, and its containing block is
 * the block-level row. */
function widgetRow(heading: string, file: string, range: string): string {
  return `<div class="hh">${widgetHead(heading, file)}${windowLabel(range)}${
    widgetButton(heading, file, range)
  }</div>`;
}

/** "54%" from counts, rounded like the KPIs; a dash with no base. */
const share = (n: number, d: number): string => d > 0 ? `${fixed(100 * n / d, 0)}%` : "–";

/** A period's commits: [all, AI-assisted] over its month keys. */
function tally(
  md: Totals["month_detail"],
  ks: string[],
): [number, number] {
  return ks.reduce<[number, number]>(
    ([c, a], k) => [c + (md[k]?.commits ?? 0), a + (md[k]?.ai ?? 0)],
    [0, 0],
  );
}

/** Lead card: the window's AI share by commits at display size, its change
against the twelve months before the window, then the all-time share. The
comparison needs five commits on each side to be worth an arrow; otherwise
it states the earlier share, and with no earlier commits it says nothing.
A window with no commits is a dash with no lines. The card's tooltip holds
the counts behind both periods. */
function leadCard(
  total: Totals,
  keys: string[],
  winRange: string,
  prevMonth: (k: string) => string,
): string {
  const md = total.month_detail;
  const before: string[] = [];
  if (keys.length) {
    let k = prevMonth(keys[0]);
    while (before.length < 12) {
      before.push(k);
      k = prevMonth(k);
    }
  }
  const [winAll, winAi] = tally(md, keys);
  const [beforeAll, beforeAi] = tally(md, before);
  // History shorter than 24 months makes the earlier period shorter; say how long it is.
  const first = Object.keys(md).sort()[0] ?? "";
  const n = first ? before.filter((k) => k >= first).length : 0;
  const span = n > 0 && n < 12 ? `${n} month${s(n)}` : "12 months";
  const winShare = share(winAi, winAll);
  const beforeShare = share(beforeAi, beforeAll);
  let change = "";
  if (winAll > 0 && beforeAll > 0) {
    if (winAll < 5 || beforeAll < 5) {
      change = `${beforeShare} in the ${span} before`;
    } else {
      const d = Number(winShare.slice(0, -1)) - Number(beforeShare.slice(0, -1));
      change = d > 0
        ? `↑ up ${d} point${s(d)} against the ${span} before`
        : d < 0
        ? `↓ down ${-d} point${s(-d)} against the ${span} before`
        : `→ level with the ${span} before`;
    }
  }
  const counts = (a: number, ai: number, pct: string): string =>
    a > 0 ? `${group(ai)} of ${group(a)} commits AI-assisted (${pct})` : "no commits";
  const tip = `${winRange || "Window"}: ${counts(winAll, winAi, winShare)}. ${span} before: ${
    counts(beforeAll, beforeAi, beforeShare)
  }.`;
  const lines = winAll > 0
    ? `${change ? `<div class="ld">${change}</div>` : ""}${
      total.commits > 0
        ? `<div class="la">${share(total.ai_commits, total.commits)} all time</div>`
        : ""
    }`
    : "";
  return `<div class="card lead" title="${esc(tip)}"><div class="kl">AI-assisted by commits, ${
    esc(winRange)
  }</div><div class="k">${winShare}</div>${lines}</div>`;
}

/** The strip: three all-time tiles in one card, divided by hairlines. A
missing figure is a dash with no sub-line, never a zero. Unattributed is
not a harness; the runner-up is named when it is within 3 points. */
function stripCard(total: Totals, life: string): string {
  const ranked = byCountDesc(total.by_harness).filter(([h, v]) => h !== UNATTR && v > 0);
  const [top, next] = ranked;
  const close = top && next && total.ai_commits > 0 &&
    100 * (top[1] - next[1]) / total.ai_commits <= 3;
  const harnessSub = !top
    ? ""
    : `${group(top[1])} of ${group(total.ai_commits)} AI-assisted commits${
      close ? `, ${esc(next[0])} ${group(next[1])}` : ""
    }`;
  const harnessTip = ranked.slice(0, 3).map(([h, v]) => `${h} ${group(v)}`).join(" · ");
  const tile = (value: string, sub: string, tip?: string): string =>
    `<div class="tile"${tip ? ` title="${esc(tip)}"` : ""}><div class="k">${value}</div>${
      sub ? `<div class="kl">${sub}</div>` : ""
    }</div>`;
  return `<div class="card strip"><div class="scap">All time, ${
    esc(life)
  }</div><div class="tiles">${
    tile(
      total.commits > 0 ? group(total.commits) : "–",
      total.commits > 0 ? `across ${group(total.repos)} repos` : "",
    )
  }${
    tile(
      share(total.ai_lines, total.lines),
      total.lines > 0 ? `${group(total.ai_lines)} of ${group(total.lines)} lines changed` : "",
    )
  }${tile(top ? esc(top[0]) : "–", harnessSub, harnessTip)}</div></div>`;
}

/** "2026-01" -> "Jan 2026". */
function monthLabel(k: string): string {
  return `${MONTHS[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;
}

/** "Jan 2026 - Dec 2026" for a set of "YYYY-MM" keys; one month reads as itself. */
function monthSpan(ks: string[]): string {
  const s = [...ks].sort();
  if (!s.length) return "";
  const a = monthLabel(s[0]), b = monthLabel(s[s.length - 1]);
  return a === b ? a : `${a} - ${b}`;
}

const UNATTR = "Unattributed";
/** Harness names with a fixed key: the six named hues, the hatched
 * "unknown tool" harness, and Unattributed. Every other name gets its key
 * from `harnessPalette`. */
const NAMED_HARNESSES: Readonly<Record<string, string>> = {
  Claude: "claude",
  Codex: "codex",
  "Ollama/PI": "ollamapi",
  PI: "pi",
  Cursor: "cursor",
  DSF: "dsf",
  "unknown tool": "unknown",
  [UNATTR]: "unattr",
};
/** The one grey series: every harness past the free hues, and the fold row. */
const OTHER_KEY = "other";

/** One page's harness colours: a `data-h` key per harness name and the
 * palette tone behind each `--h-*` custom property. */
export interface HarnessPalette {
  /** Every harness name the page draws, in the page's own order. */
  readonly names: readonly string[];
  /** The `data-h` key of each harness name. */
  readonly keys: Readonly<Record<string, string>>;
  /** The tone behind each key's `--h-*` property, per theme. */
  readonly tones: Readonly<Record<string, Tone>>;
  /** Every key with a `--h-*` property, in page order; Other is always last. */
  readonly order: readonly string[];
  /** The key of a harness name; a name outside the palette joins Other. */
  readonly keyOf: (name: string) => string;
}

/** Harness colours for a page, from the harness names it draws, in its
 * order. A named harness keeps its hue; "unknown tool" stays hatched in the
 * Unknown family tone; Unattributed keeps its neutral. Every other name
 * takes the first free hue in `freeHarnessHues`'s fixed order, and once
 * none is left it joins the Other series. The result depends on nothing but
 * which names are present, in the given order. */
export function harnessPalette(names: readonly string[]): HarnessPalette {
  const keys: Record<string, string> = {};
  const tones: Record<string, Tone> = {};
  const order: string[] = [];
  const used: string[] = [];
  const unnamed: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    const named = NAMED_HARNESSES[name];
    if (named) {
      keys[name] = named;
      order.push(named);
      if (named !== "unknown" && named !== "unattr") used.push(named);
    } else {
      unnamed.push(name);
    }
  }
  const free: string[] = freeHarnessHues(used);
  unnamed.forEach((name: string, i: number): void => {
    const hue = free[i];
    const key = hue ? `u${i + 1}` : OTHER_KEY;
    keys[name] = key;
    if (hue) {
      tones[key] = HARNESS_COLORS[hue];
      order.push(key);
    }
  });
  if (!order.includes(OTHER_KEY)) order.push(OTHER_KEY);
  for (const key of order) {
    tones[key] ??= key === "unknown"
      ? FAMILY_COLORS.Unknown
      : key === "unattr"
      ? FAMILY_COLORS.Unattributed
      : HARNESS_COLORS[key];
  }
  return {
    names: [...seen],
    keys,
    tones,
    order,
    keyOf: (name: string): string => keys[name] ?? OTHER_KEY,
  };
}

/** Every harness name a page draws: all time by rank, then any name only
 * the months or the model list add, in the order first seen. */
export function pageHarnesses(total: Totals): string[] {
  const names: string[] = [];
  const add = (name: string): void => {
    if (name && !names.includes(name)) names.push(name);
  };
  for (const h of Object.keys(total.by_harness)) add(h);
  for (const d of Object.values(total.month_detail)) {
    for (const h of Object.keys(d.harness)) add(h);
  }
  for (const m of Object.keys(total.by_harness_model)) add(m.slice(0, m.indexOf(" (")));
  return names;
}

/** The palette's custom properties for one theme: the card, one colour per
 * model family and one per harness key on the page. Injected in `:root`
 * and again under the dark scheme, so every surface flips together. */
function paletteVars(p: HarnessPalette, theme: keyof Tone): string {
  const families = FAM_ORDER.map((f) => `--f-${famClass(f)}:${FAMILY_COLORS[f][theme]}`);
  const harnesses = p.order.map((k) => `--h-${k}:${p.tones[k][theme]}`);
  return [`--card:${CARD[theme]}`, ...families, ...harnesses].join(";");
}

/** The rule that gives every present harness key its `--hc` colour: one
 * `[data-h=key]` rule per key, so no rule names a hue. */
function harnessColourRules(p: HarnessPalette): string {
  return p.order.map((k) => `[data-h=${k}]{--hc:var(--h-${k})}`).join("");
}

/** Hover isolate: the hovered or focused series keeps full opacity while
 * the rest of the chart fades (the fade rule is static). One selector per
 * present key. */
function harnessIsolate(p: HarnessPalette): string {
  return p.order
    .map((k) => `.hchart:has([data-h=${k}]:is(:hover,:focus-visible)) [data-h=${k}]`)
    .join(",") + "{opacity:1}";
}

/** One family's swatch rule: a flat fill in its colour, or the hatch for
 * Unknown. */
function familyRule(f: string): string {
  const cls = famClass(f);
  const fill = f === "Unknown"
    ? `repeating-linear-gradient(135deg,var(--f-${cls}) 0 3px,transparent 3px 6px),var(--track)`
    : `var(--f-${cls})`;
  return `.f-${cls}{background:${fill};--hc:var(--f-${cls})}`;
}
const FAMILY_RULES = FAM_ORDER.map(familyRule).join("");

/** The hatch of the hatched series: the Unknown family tone over the track. */
const HATCH = "repeating-linear-gradient(135deg,var(--f-Unknown) 0 3px,transparent 3px 6px)";
/** Heatmap tier relative to the window's largest cell: 0 is empty, then
 * up to a quarter, a half, three quarters, and above. */
const bucket = (n: number, max: number): number =>
  n <= 0 ? 0 : Math.min(4, Math.ceil(100 * n / max / 25));

/** Legend order for one view of the window: the series present in the
 * window, largest by window count first, ties in all-time rank, then the
 * closers (Unattributed, and Unknown above it in the family view) in the
 * order given, so Unattributed is never a top series. */
function windowOrder(
  present: Set<string>,
  tots: Record<string, number>,
  rankOf: (name: string) => number,
  closers: readonly string[],
): string[] {
  return [
    ...[...present].filter((n) => !closers.includes(n)).sort((a, b) =>
      tots[b] - tots[a] || rankOf(a) - rankOf(b)
    ),
    ...closers.filter((n) => present.has(n)),
  ];
}

/** The one monthly card, "Commits per month". Two stacked views of the
 * same window, by harness (the default) and by model family, chosen by two
 * radio chips styled in CSS alone, so the switch needs no script, works
 * from the keyboard, and shows the harness view without one. Each legend
 * lists only the series in the window, largest first, Unattributed last,
 * and carries the window counts, so it sums to the columns. AI series
 * stack up from the baseline, largest at the bottom; Unattributed is the
 * top segment of every column, and Unknown the top coloured one in the
 * family view. The harness-by-month heatmap sits on the same month grid,
 * under one shared month header row, so its cells line up with the columns.
 * Tooltips: ONE shared `<div popover="manual">` driven by delegated
 * pointerover/focusin JS. Chosen over popover="hint": hint mode is not yet
 * in every stable engine (could not confirm via MDN), while "manual"
 * (Chrome 114+, Firefox 125+, Safari 17+) has the same show/hide API and
 * never light-dismisses. */
function commitsCard(
  total: Totals,
  palette: HarnessPalette,
  keys: string[],
  partial: string,
  range: string,
): string {
  const md = total.month_detail;
  const bm = total.by_month;
  const cnt = (m: string, h: string): number => md[m]?.harness?.[h] ?? 0;
  const hRank = byCountDesc(total.by_harness).map(([h]) => h);
  const rankIn = (rank: readonly string[]) => (h: string): number => {
    const i = rank.indexOf(h);
    return i < 0 ? rank.length : i;
  };
  const harnesses = new Set<string>();
  for (const k of keys) {
    for (const h of Object.keys(md[k]?.harness ?? {})) {
      if (cnt(k, h) > 0) harnesses.add(h);
    }
  }
  // The legend counts the window, so it sums to the columns.
  const hTots: Record<string, number> = {};
  for (const h of harnesses) hTots[h] = keys.reduce((a, k) => a + cnt(k, h), 0);
  const hOrder = windowOrder(harnesses, hTots, rankIn(hRank), [UNATTR]);
  // A month's family counts: AI families from by_month, Unattributed from
  // month_detail, which is authoritative for the commit total.
  const famCnt = (m: string, f: string): number => {
    if (f === UNATTR) {
      const d = md[m];
      return d ? d.commits - d.ai : bm[m]?.[UNATTR] ?? 0;
    }
    return bm[m]?.[f] ?? 0;
  };
  const fams = new Set<string>();
  for (const k of keys) {
    for (const f of Object.keys(bm[k] ?? {})) {
      if (famCnt(k, f) > 0) fams.add(f);
    }
    if (famCnt(k, UNATTR) > 0) fams.add(UNATTR);
  }
  const fTots: Record<string, number> = {};
  for (const f of fams) fTots[f] = keys.reduce((a, k) => a + famCnt(k, f), 0);
  const fOrder = windowOrder(fams, fTots, rankIn(FAM_ORDER), ["Unknown", UNATTR]);
  const tots = keys.map((k) => md[k]?.commits ?? hOrder.reduce((a, h) => a + cnt(k, h), 0));
  const peak = Math.max(1, ...tots);
  const peakCell = Math.max(1, ...keys.flatMap((k) => hOrder.map((h) => cnt(k, h))));
  const tip = (h: string, t: string): string => `data-h="${palette.keyOf(h)}" data-t="${esc(t)}"`;
  // Every row of the card, chart columns, month header and heatmap cells,
  // carries this template, so a cell sits under its column.
  const grid = `grid-template-columns:96px repeat(${keys.length},minmax(30px,1fr));min-width:${
    96 + keys.length * 34
  }px`;
  const monthTag = (k: string): string => k.slice(2).replaceAll("-", "/");
  const column = (i: number, bar: string, sofar: string): string => {
    const n = tots[i];
    return `<div class="hcol${sofar ? " partial" : ""}"><div class="htot">${
      n ? group(n) : "–"
    }</div>${bar}</div>`;
  };
  // Both stacks are written bottom to top: the flex column is reversed, so
  // the first segment in the DOM sits on the baseline and the last takes
  // the top corners.
  const hCols = keys.map((k, i) => {
    const sofar = k === partial ? ", so far" : "";
    const segs = hOrder.filter((h) => cnt(k, h)).map((h) => {
      const v = cnt(k, h);
      return `<span class="hseg" ${
        tip(h, `${k} · ${h}: ${v} commit${s(v)} (${pc(v, tots[i])})`)
      } style="--c:${fixed(100 * v / peak, 2)}%;--s:${
        fixed(100 * v / Math.max(1, tots[i]), 2)
      }%"></span>`;
    }).join("");
    const t = tots[i];
    const bar = `<div class="hbar" data-t="${esc(`${k}: ${t} commit${s(t)}${sofar}`)}">${
      segs || `<span class="hz" data-t="${k}: 0 commits${sofar}"></span>`
    }</div>`;
    return column(i, bar, sofar);
  }).join("");
  const fCols = keys.map((k, i) => {
    const sofar = k === partial ? ", so far" : "";
    const segs = fOrder.filter((f) => famCnt(k, f)).map((f) => {
      const v = famCnt(k, f);
      return `<span class="cseg f-${famClass(f)}" data-t="${
        esc(`${k} · ${f}: ${v} commit${s(v)} (${pc(v, tots[i])})`)
      }" style="--c:${fixed(100 * v / peak, 2)}%;--s:${
        fixed(100 * v / Math.max(1, tots[i]), 2)
      }%"></span>`;
    }).join("");
    const d = md[k];
    const ai = d?.ai ?? tots[i] - famCnt(k, UNATTR);
    const pct = tots[i] ? pc(ai, tots[i]) : "–";
    const bar = `<div class="hbar" data-t="${
      esc(
        tots[i]
          ? `${k}: ${tots[i]} commit${s(tots[i])}, ${pct} AI-assisted${sofar}`
          : `${k}: no commits${sofar}`,
      )
    }">${segs || `<span class="hz" data-t="${k}: no commits${sofar}"></span>`}</div>`;
    return column(i, bar, sofar);
  }).join("");
  const legendRow = (cls: string, order: string[], totsOf: Record<string, number>): string =>
    `<div class="legend ${cls}">${
      order.map((n) =>
        `<span class="lg"${cls === "lg-h" ? ` data-h="${palette.keyOf(n)}"` : ""}>${
          cls === "lg-h"
            ? `<span class="sw hs"></span>`
            : `<span class="sw f-${famClass(n)}"></span>`
        }${esc(n)} <em>${group(totsOf[n] ?? 0)}</em></span>`
      ).join("")
    }</div>`;
  const rows = hOrder.map((h) =>
    `<div class="hrow" style="${grid}"><span class="hname lg" data-h="${palette.keyOf(h)}">${
      esc(h)
    }</span>${
      keys.map((k) => {
        const v = cnt(k, h);
        return `<span class="hc b${bucket(v, peakCell)}" ${
          tip(h, `${k} · ${h}: ${v} ${v === 1 ? "commit" : "commits"}`)
        }></span>`;
      }).join("")
    }</div>`
  ).join("");
  const monthsRow = `<div class="hrow hmonths" style="${grid}"><span class="hname"></span>${
    keys.map((k) => `<span class="hcl">${monthTag(k)}</span>`).join("")
  }</div>`;
  const cgrid = (cls: string, cols: string, id: string, view: string): string =>
    `<div class="${cls}" style="${grid}" role="img" tabindex="0" aria-label="${
      esc(`Commits per month by ${view}, ${range}`)
    }" aria-details="${id}" data-t="${
      esc(
        `By ${view}, ${range}: ${commits(winCommits)}${
          winCommits ? `, ${group(winAi)} AI-assisted (${pc(winAi, winCommits)})` : ""
        }`,
      )
    }"><span class="hname"></span>${cols}</div>`;
  const heading = "Commits per month";
  const chip = (id: string, label: string, on: boolean): string =>
    `<span class="chip"><input type="radio" name="cview" id="${id}"${
      on ? " checked" : ""
    }><label for="${id}">${label}</label></span>`;
  // One hidden table per chart, mirroring what the columns, segments and
  // cells draw and what their tooltips say. The partial month says so in
  // its row header.
  const winCommits = tots.reduce((a, b) => a + b, 0);
  const aiOf = (i: number): number => {
    const d = md[keys[i]];
    return d?.ai ?? tots[i] - cnt(keys[i], UNATTR);
  };
  const winAi = keys.reduce((a, _, i) => a + aiOf(i), 0);
  const colTable = (
    id: string,
    view: string,
    order: string[],
    countOf: (k: string, n: string) => number,
  ): string =>
    dataTable(
      id,
      `Commits per month by ${view}, ${range}`,
      `Commits per month by ${view}`,
      ["Month", "Commits", "AI-assisted", ...order],
      keys.map((k, i) =>
        `${thRow(`${monthLabel(k)}${k === partial ? " (so far)" : ""}`)}<td>${
          group(tots[i])
        }</td><td>${tots[i] ? `${group(aiOf(i))} (${pc(aiOf(i), tots[i])})` : "0"}</td>${
          order.map((n) => `<td>${group(countOf(k, n))}</td>`).join("")
        }`
      ),
      view === "harness" ? "h" : "f",
    );
  return `<div class="card full hchart wcv"><div class="hh">${
    widgetHead(heading, "commits-by-month")
  }<label class="tgl"><input type="checkbox" id="hshare"><span class="tk"></span>Show as share of month</label>${
    windowLabel(range)
  }${widgetButton(heading, "commits-by-month", range)}</div>
<fieldset class="views"><legend class="vh">Stack by</legend>${
    chip("v-harness", "By harness", true)
  }${chip("v-family", "By model family", false)}</fieldset>
<div class="mfade"><div class="mwrap"><figure class="hfig">${
    cgrid("cgrid view-h", hCols, "tbl-cols-h", "harness")
  }${cgrid("cgrid view-f", fCols, "tbl-cols-f", "model family")}</figure>
${legendRow("lg-h", hOrder, hTots)}${legendRow("lg-f", fOrder, fTots)}
<div class="hmap" role="img" aria-label="${
    esc(`Commits per harness per month, ${range}`)
  }" aria-details="tbl-heat"><div class="hhead">Commits per harness per month</div>${monthsRow}${rows}
<div class="hless">Less <span class="hc b0"></span><span class="hc b1"></span><span class="hc b2"></span><span class="hc b3"></span><span class="hc b4"></span> More</div></div></div></div>
${
    dataTables([
      colTable("tbl-cols-h", "harness", hOrder, cnt),
      colTable("tbl-cols-f", "model family", fOrder, famCnt),
      dataTable(
        "tbl-heat",
        `Commits per harness per month, ${range}`,
        "Commits per harness per month",
        ["Harness", ...keys.map(monthLabel)],
        hOrder.map((h) => `${thRow(h)}${keys.map((k) => `<td>${group(cnt(k, h))}</td>`).join("")}`),
      ),
    ])
  }</div>
<div id="htip" popover="manual" role="tooltip"></div></div>
<script>(()=>{const t=document.getElementById("htip");if(!t)return;const s=e=>e.target.closest&&e.target.closest("[data-t]");
const on=e=>{const c=s(e);if(!c||!c.dataset.t){return}t.textContent=c.dataset.t;t.showPopover();const r=c.getBoundingClientRect(),w=t.offsetWidth;
t.style.left=Math.max(4,Math.min(r.left+r.width/2-w/2,innerWidth-w-4))+"px";t.style.top=Math.max(4,r.top-t.offsetHeight-6)+"px"};
const off=()=>{if(t.matches(":popover-open"))t.hidePopover()};
document.addEventListener("pointerover",e=>s(e)?on(e):off());document.addEventListener("focusin",e=>s(e)?on(e):off());
document.addEventListener("focusout",off);document.addEventListener("keydown",e=>{if(e.key==="Escape")off()});addEventListener("scroll",off,{capture:true,passive:true})})()</script>`;
}

/** Inline script: draws the summary image and copies or downloads it. */
const SHARE_SCRIPT = String
  .raw`(()=>{const d=document,b=d.getElementById("sharebtn"),m=d.getElementById("sharemsg"),j=d.getElementById("sharedata");if(!b||!m||!j)return;let D;try{D=JSON.parse(j.textContent)}catch{return}
const W=1200,H=630,S=2,M=60,CW=W-2*M;
const draw=()=>{const cs=getComputedStyle(d.documentElement),v=n=>cs.getPropertyValue(n).trim()||cs.color,fam=getComputedStyle(d.body).fontFamily;
const cv=d.createElement("canvas");cv.width=W*S;cv.height=H*S;const x=cv.getContext("2d");if(!x)throw new Error("canvas");x.scale(S,S);x.textBaseline="alphabetic";
const rr=(a,b,w,h,q)=>{x.beginPath();x.moveTo(a+q,b);x.arcTo(a+w,b,a+w,b+h,q);x.arcTo(a+w,b+h,a,b+h,q);x.arcTo(a,b+h,a,b,q);x.arcTo(a,b,a+w,b,q);x.closePath()};
const put=(t,px,y,sp)=>{t.split(/(\d+)/).forEach(p=>{if(!p)return;if(/^\d+$/.test(p)){const w=Math.max(...[..."0123456789"].map(g=>x.measureText(g).width));for(const g of p){x.fillText(g,px+(w-x.measureText(g).width)/2,y);px+=w}}else if(sp){for(const g of p){x.fillText(g,px,y);px+=x.measureText(g).width+sp}}else{x.fillText(p,px,y);px+=x.measureText(p).width}});return px};
x.fillStyle=v("--card");x.fillRect(0,0,W,H);x.fillStyle=v("--mute");x.font="600 14px "+fam;put(D.brand,M,52,3);
x.fillStyle=v("--ink");x.font="700 130px "+fam;const hb=52+64+x.measureText("0").actualBoundingBoxAscent;put(D.hero,M,hb);
x.font="400 23px "+fam;const lb=hb+32+x.measureText("A").actualBoundingBoxAscent;put(D.heroLabel,M,lb);
x.fillStyle=v("--mute");x.font="400 20px "+fam;let y=lb+52;[D.scale,D.topLine,D.linesLine].forEach(t=>{put(t,M,y);y+=36});
const by=y-36+40,BH=12;x.fillStyle=v("--track");rr(M,by,CW,BH,BH/2);x.fill();x.save();rr(M,by,CW,BH,BH/2);x.clip();let px=M;D.segments.forEach(g=>{const w=CW*g.width/100;x.fillStyle=v(g.color);x.fillRect(px,by,w,BH);px+=w});x.restore();
x.font="400 14px "+fam;let lx=M;const ly=by+BH+26;D.segments.forEach((g,i)=>{if(i){x.fillStyle=v("--mute");lx=put(" · ",lx,ly)}x.fillStyle=v(g.color);rr(lx,ly-10,10,10,2);x.fill();lx+=16;x.fillStyle=v("--mute");lx=put(g.label+" "+g.pct,lx,ly)});
x.font="400 13px "+fam;x.fillStyle=v("--mute");put(D.footer,M,H-40);return cv};
b.hidden=false;let tm;const say=t=>{m.textContent=t;clearTimeout(tm);tm=setTimeout(()=>{m.textContent=""},6000)};
const OK="Summary image copied. Paste it anywhere.",DL="Could not copy here, so I downloaded ai-contribution.png instead.",NO="Could not copy or download. Try again, or take a screenshot.";
const dl=blob=>{const u=URL.createObjectURL(blob),a=d.createElement("a");a.href=u;a.download="ai-contribution.png";d.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)};
b.addEventListener("click",()=>{let c;try{c=draw()}catch{say(NO);return}const png=new Promise((res,rej)=>c.toBlob(x=>x?res(x):rej(new Error("toBlob")),"image/png"));const fall=()=>png.then(x=>{dl(x);say(DL)},()=>say(NO));let w;try{w=navigator.clipboard.write([new ClipboardItem({"image/png":png})])}catch{w=Promise.reject()}w.then(()=>say(OK),fall)})})()`;

/** Inline script: traces a chart card's plot onto a canvas, frames it with a fresh
title and footer, then copies or downloads it. Paints only backgrounds, borders,
radii, clipping, opacity, text and the Unknown hatch. Last, it marks each
scroll wrapper (`.mfade`) with whether more content sits to the right, so
the right-edge fade shows only then and hides once scrolled to the end. The
data table disclosures (`.data` in their `.drow`) are left out, open or
closed. */
const WIDGET_SCRIPT = String
  .raw`(()=>{const d=document,m=d.getElementById("wmsg"),bs=d.querySelectorAll(".wbtn");if(!m||!bs.length)return;
const traceCard=(cardEl,opts)=>{const S=2,kids=[...cardEl.children].filter(e=>e.nodeType===1&&!e.matches(opts.skip));if(!kids.length)throw new Error("empty");let x0=1/0,y0=1/0,x1=-1/0,y1=-1/0;kids.forEach(e=>{const r=e.getBoundingClientRect();x0=Math.min(x0,r.left);y0=Math.min(y0,r.top);x1=Math.max(x1,r.right);y1=Math.max(y1,r.bottom)});if(!isFinite(x0))throw new Error("empty");const cr={left:x0,top:y0,width:x1-x0,height:y1-y0},cv=d.createElement("canvas");cv.width=Math.round(cr.width*S);cv.height=Math.round(cr.height*S);
const x=cv.getContext("2d"),probe=d.createElement("canvas");probe.width=probe.height=1;const pr=probe.getContext("2d",{willReadFrequently:true});if(!x||!pr)throw new Error("canvas");x.scale(S,S);x.textBaseline="alphabetic";
const skipped=[];
const px=v=>parseFloat(v)||0,snap=v=>Math.round(v*S)/S;
const color=c=>{pr.clearRect(0,0,1,1);pr.fillStyle="rgba(0,0,0,0)";pr.fillStyle=c;pr.fillRect(0,0,1,1);return pr.getImageData(0,0,1,1).data[3]?c:null};
const box=r=>{const l=snap(r.left-cr.left),t=snap(r.top-cr.top);return{x:l,y:t,w:snap(r.right-cr.left)-l,h:snap(r.bottom-cr.top)-t}};
const radii=(cs,w)=>[cs.borderTopLeftRadius,cs.borderTopRightRadius,cs.borderBottomRightRadius,cs.borderBottomLeftRadius].map(v=>{const a=v.split(" ")[0];return a.endsWith("%")?w*px(a)/100:px(a)});
const shrink=(q,n)=>q.map(v=>Math.max(0,v-n));
const path=(b,q)=>{x.beginPath();x.roundRect(b.x,b.y,Math.max(0,b.w),Math.max(0,b.h),q)};
const hatch=b=>{const T=Math.round(6*Math.SQRT2*S),h=T/2,tile=d.createElement("canvas");tile.width=tile.height=T;const g=tile.getContext("2d");if(!g)return null;const v=getComputedStyle(d.documentElement);
g.fillStyle=v.getPropertyValue("--track").trim();g.fillRect(0,0,T,T);g.fillStyle=v.getPropertyValue("--f-Unknown").trim();
[[[0,0],[h,0],[0,h]],[[T,0],[T,h],[h,T],[0,T]]].forEach(p=>{g.beginPath();p.forEach(([a,c],i)=>i?g.lineTo(a,c):g.moveTo(a,c));g.closePath();g.fill()});
const p=x.createPattern(tile,"repeat");if(p)p.setTransform(new DOMMatrix().translate(b.x,b.y).scale(1/S));return p};
const paint=(cs,b)=>{if(b.w<=0||b.h<=0)return;const q=radii(cs,b.w),bg=color(cs.backgroundColor);
if(bg){x.fillStyle=bg;path(b,q);x.fill()}
const bi=cs.backgroundImage;if(bi&&bi!=="none"){if(bi.startsWith("repeating-linear-gradient(")){const p=hatch(b);if(p){x.fillStyle=p;path(b,q);x.fill()}}else{skipped.push(bi)}}
const w=[px(cs.borderTopWidth),px(cs.borderRightWidth),px(cs.borderBottomWidth),px(cs.borderLeftWidth)];if(!w.some(n=>n>0))return;
const cols=[cs.borderTopColor,cs.borderRightColor,cs.borderBottomColor,cs.borderLeftColor],bc=color(cols[w.findIndex(n=>n>0)]);if(!bc)return;
if(w.every(n=>n===w[0])&&cols.every(c=>c===cols[0])){const n=w[0];x.strokeStyle=bc;x.lineWidth=n;path({x:b.x+n/2,y:b.y+n/2,w:b.w-n,h:b.h-n},shrink(q,n/2));x.stroke();return}
x.fillStyle=bc;path(b,q);x.roundRect(b.x+w[3],b.y+w[0],Math.max(0,b.w-w[3]-w[1]),Math.max(0,b.h-w[0]-w[2]),shrink(q,Math.max(...w)));x.fill("evenodd")};
const transform=(t,k)=>k==="uppercase"?t.toUpperCase():k==="lowercase"?t.toLowerCase():k==="capitalize"?t.replace(/(^|\s)(\S)/g,(_,a,c)=>a+c.toUpperCase()):t;
const setFont=cs=>{x.font=[cs.fontStyle,cs.fontVariant==="small-caps"?"small-caps":"normal",cs.fontWeight,cs.fontSize,cs.fontFamily].join(" ");x.letterSpacing=cs.letterSpacing==="normal"?"0px":cs.letterSpacing;x.wordSpacing=cs.wordSpacing==="normal"?"0px":cs.wordSpacing};
const write=(t,a,y,cs)=>{if(!cs.fontVariantNumeric.includes("tabular-nums")){x.fillText(t,a,y);return}
const dw=Math.max(...[..."0123456789"].map(g=>x.measureText(g).width));t.split(/(\d)/).forEach(p=>{if(!p)return;const digit=/^\d$/.test(p),w=x.measureText(p).width;x.fillText(p,digit?a+(dw-w)/2:a,y);a+=digit?dw:w})};
const text=(node,el,cs,alpha)=>{const raw=node.textContent||"";if(!/\S/.test(raw))return;const fill=color(cs.color);if(!fill)return;
const range=d.createRange();range.selectNodeContents(node);
const rects=()=>[...range.getClientRects()].filter(r=>r.width>0);
const span=(a,b)=>{range.setStart(node,a);range.setEnd(node,b);return rects()};
const first=raw.search(/\S/),last=raw.trimEnd().length,lines=[];
if(span(first,last).length>1){let a=first;while(a<last){let lo=a+1,hi=last;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(span(a,mid).length>1)hi=mid-1;else lo=mid}lines.push([a,lo]);a=lo;while(a<last&&/\s/.test(raw[a]))a++}}else{lines.push([first,last])}
setFont(cs);x.fillStyle=fill;x.globalAlpha=alpha;
lines.forEach(([a,b])=>{const part=raw.slice(a,b).trimEnd();if(!part)return;const r=span(a,a+part.length)[0];if(!r)return;
let t=transform(part.replace(/\s+/g," "),cs.textTransform);const lx=r.left-cr.left,m0=x.measureText(t),y=r.bottom-cr.top-(m0.fontBoundingBoxDescent??px(cs.fontSize)*.22);
let clip=null;if(cs.overflowX!=="visible"&&cs.display!=="inline"){const er=el.getBoundingClientRect(),left=er.left+px(cs.borderLeftWidth)+px(cs.paddingLeft),width=er.width-px(cs.borderLeftWidth)-px(cs.borderRightWidth)-px(cs.paddingLeft)-px(cs.paddingRight);
if(r.right>left+width+.5){clip={x:left-cr.left,y:r.top-cr.top,w:width,h:r.height};if(cs.textOverflow==="ellipsis"){const max=left+width-r.left;while(t&&x.measureText(t+"…").width>max)t=t.slice(0,-1);t+="…"}}}
if(clip){x.save();path(clip,0);x.clip()}write(t,lx,y,cs);if(clip)x.restore()})};
const walk=(el,alpha)=>{if(el.matches(".wbtn,.tgl,#htip"))return;const cs=getComputedStyle(el);if(cs.display==="none")return;
const a=alpha*(cs.opacity===""?1:Number(cs.opacity)),shown=cs.visibility==="visible",b=box(el.getBoundingClientRect());
if(shown){x.globalAlpha=a;paint(cs,b)}
const clips=cs.display!=="inline"&&(cs.overflowX!=="visible"||cs.overflowY!=="visible");
if(clips){const l=px(cs.borderLeftWidth),t=px(cs.borderTopWidth);x.save();path({x:b.x+l,y:b.y+t,w:el.clientWidth,h:el.clientHeight},shrink(radii(cs,b.w),Math.max(l,t)));x.clip()}
el.childNodes.forEach(n=>{if(n.nodeType===1)walk(n,a);else if(n.nodeType===3&&shown)text(n,el,cs,a)});
if(clips)x.restore()};
kids.forEach(e=>walk(e,1));
if(skipped.length)console.warn("gitstats: background images left out of the copied image",skipped);
return cv};
let tm;const say=(btn,t)=>{m.style.left="0px";m.textContent=t;const r=btn.getBoundingClientRect();m.style.left=Math.max(4,r.right-m.offsetWidth)+scrollX+"px";m.style.top=r.bottom+6+scrollY+"px";clearTimeout(tm);tm=setTimeout(()=>{m.textContent=""},6000)};
const OK="Chart image copied. Paste it anywhere.",NO="Could not copy or download. Try again, or take a screenshot.";
const dl=(blob,name)=>{const u=URL.createObjectURL(blob),a=d.createElement("a");a.href=u;a.download=name;d.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)};
const exportCard=(card,b)=>{const t=traceCard(card,{skip:".hh,h2,.wbtn,.note,details,.vh,.data,.drow"});const S=2,q=v=>parseFloat(v)||0,h2=card.querySelector("h2");if(!t||!h2)throw new Error("card");
const hs=card.querySelector("#hshare"),vf=card.querySelector("#v-family"),HA=CSS.supports("selector(:has(*))"),suf=vf?((HA&&vf.checked)?" · by model family":" · by harness")+((HA&&hs&&hs.checked)?" · share of month":""):"";const tw=t.width/S,th=t.height/S,hc=getComputedStyle(h2),v=getComputedStyle(d.documentElement),tok=n=>v.getPropertyValue(n).trim(),m=20,tB=52,fB=34,fw=tw+m*2,fh=tB+th+fB+m,c2=d.createElement("canvas");c2.width=Math.round(fw*S);c2.height=Math.round(fh*S);const g=c2.getContext("2d");if(!g)throw new Error("canvas");g.scale(S,S);g.textBaseline="alphabetic";
g.fillStyle=tok("--card");g.beginPath();g.roundRect(0,0,fw,fh,12);g.fill();
const fam=hc.fontFamily,fs=30,ls=q(hc.letterSpacing)*(fs/(q(hc.fontSize)||13));let head=(b.dataset.head||"").trim();if(hc.textTransform==="uppercase")head=head.toUpperCase();const cw=fw-m*2;
g.letterSpacing=ls+"px";g.font="700 "+fs+"px "+fam;const w1=g.measureText(head).width;g.letterSpacing="0px";g.font="500 15px "+fam;const w2=suf?g.measureText(suf).width+8:0;
let f2=fs;if(w1+w2>cw&&w1>0)f2=Math.max(11,Math.floor(fs*cw/(w1+w2)));g.letterSpacing=ls*(f2/fs)+"px";g.font="700 "+f2+"px "+fam;const tw1=g.measureText(head).width;
g.fillStyle=hc.color;g.fillText(head,m,m+f2-8);g.letterSpacing="0px";g.font="500 15px "+fam;g.fillStyle=tok("--mute");if(suf)g.fillText(suf,m+tw1+8,m+f2-8);
g.drawImage(t,m,tB,tw,th);
const fy=fh-m+4;g.fillStyle=tok("--line");g.fillRect(m,fy-16,fw-2*m,1);g.fillStyle=tok("--mute");g.letterSpacing="1.5px";g.font="600 12px "+fam;g.fillText("GITSTATS",m,fy);
if(b.dataset.range){g.letterSpacing="0px";g.font="400 12px "+fam;const rw=g.measureText(b.dataset.range).width;g.fillText(b.dataset.range,fw-m-rw,fy)}return c2};
bs.forEach(b=>{const card=b.closest(".wcv"),name=b.dataset.file;if(!card||!name)return;b.hidden=false;
b.addEventListener("click",()=>{let c;try{c=exportCard(card,b)}catch{say(b,NO);return}
const png=new Promise((res,rej)=>c.toBlob(x=>x?res(x):rej(new Error("toBlob")),"image/png"));const fall=()=>png.then(x=>{dl(x,name);say(b,"Could not copy here, so I downloaded "+name+" instead.")}).catch(()=>say(b,NO));
let w;try{w=navigator.clipboard.write([new ClipboardItem({"image/png":png})])}catch{w=Promise.reject()}w.then(()=>say(b,OK),fall)})});
const wraps=d.querySelectorAll(".mfade"),setFade=w=>{const s=w.firstElementChild;if(!s)return;const more=s.scrollWidth>s.clientWidth+1&&s.scrollLeft+s.clientWidth<s.scrollWidth-1;w.dataset.canscroll=more?"yes":"no"};
wraps.forEach(w=>{const s=w.firstElementChild;if(!s)return;setFade(w);s.addEventListener("scroll",()=>setFade(w),{passive:true});addEventListener("resize",()=>setFade(w))})})()`;

/** The page with no commits at all: one short card saying what gitstats
 * reads and what to run again. Remote mode also names the sign-in. */
function emptyCard(remote: boolean): string {
  const reads = remote
    ? "gitstats reads the commit history of your GitHub repositories over the network"
    : "gitstats reads the commit history of your local checkouts";
  return `<div class="card empty"><h2>No commits to show yet</h2><p>None matched your authors file so far. ${reads} and counts the commits whose author email matches a pattern in that file. Check the patterns${
    remote ? ", sign in with gh or set GITHUB_TOKEN" : ""
  }, then run <code>gitstats${remote ? "" : " --local"}</code> again.</p></div>`;
}

/** Renders the HTML dashboard. Port of Python `render`. The scan scope is
 * intentionally NOT drawn: the page must not name folders or accounts. */
export function renderHtml(
  total: Totals,
  per: Record<string, Summary>,
  chrome?: RemoteChrome,
): string {
  const bm = total.by_month;
  const bmKeys = Object.keys(bm);
  const now = new Date();
  const end = bmKeys.length
    ? bmKeys.reduce((a, b) => (b > a ? b : a))
    : `${String(now.getFullYear()).padStart(4, "0")}-${pad2(now.getMonth() + 1)}`;
  const prevMonth = (k: string): string => {
    let [y, mo] = k.split("-").map(Number);
    mo -= 1;
    if (mo === 0) [y, mo] = [y - 1, 12];
    return `${String(y).padStart(4, "0")}-${pad2(mo)}`;
  };
  const shift = (k: string, n: number): string => {
    let r = k;
    for (let i = 0; i < n; i++) r = prevMonth(r);
    return r;
  };
  // Anchor the window to the data: start at the first month with commits,
  // never older than 12 months back, but at least 6 columns wide.
  const firstData = bmKeys.length ? bmKeys.reduce((a, b) => (a < b ? a : b)) : end;
  const start = [firstData, shift(end, 11)].sort().pop() as string;
  const startPadded = start > shift(end, 5) ? shift(end, 5) : start;
  const keys: string[] = [];
  let cur = end;
  while (cur >= startPadded) {
    keys.push(cur);
    cur = prevMonth(cur);
  }
  keys.reverse();
  // The generation month, when the window ends on it, is still filling up.
  // The generation month, when the window ends on it, is still filling up.
  // It is named by the local calendar and again by UTC, since the two can
  // disagree around the turn of a month.
  const genMonth = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  const partialKey = end === genMonth || end === now.toISOString().slice(0, 7) ? end : "";
  // With no months to span, the window reads as the generation month, never
  // an empty string.
  const winRange = monthSpan(keys) || monthLabel(genMonth);
  // All-time caption: the months in month_detail, else the generation month.
  const life = monthSpan(Object.keys(total.month_detail)) ||
    monthRange(Object.keys(total.month_detail), now);
  const famCommits: Record<string, number> = { ...total.by_family };
  famCommits["Unattributed"] = total.commits - total.ai_commits;
  // The family table lists the families present, in the legend's order.
  const famRows = FAM_ORDER.filter((f) =>
    (famCommits[f] ?? 0) > 0 || (total.lines_by_family[f] ?? 0) > 0
  ).map((f) =>
    `<tr><td><span class="sw f-${famClass(f)}"></span>${esc(f)}</td><td class="n">${
      share(famCommits[f] ?? 0, total.commits)
    }</td><td class="n">${share(total.lines_by_family[f] ?? 0, total.lines)}</td></tr>`
  ).join("");
  const repoRows = Object.entries(per).sort((a, b) => b[1].commits - a[1].commits)
    .map(([name, r]) => {
      const fc: Record<string, number> = { ...r.by_family };
      fc["Unattributed"] = r.commits - r.ai_commits;
      const top = Object.keys(r.by_harness)[0] ?? "–";
      // A long name truncates; its title carries it in full.
      return `<tr><td><span class="rn"${name.length > 30 ? ' tabindex="0"' : ""} title="${
        esc(name)
      }">${esc(name)}</span></td><td class="n">${group(r.commits)}</td><td class="n">${
        fixed(r.ai_pct, 0)
      }%</td>` +
        `<td class="n">${fixed(r.ai_lines_pct, 0)}%</td><td>${esc(top)}</td><td class="sc">${
          stack(fc, r.commits)
        }</td></tr>`;
    });
  // One row per window month, newest first, built from the window keys: a
  // month without commits (no entry in month_detail) is a dash row.
  const DASH_ROW =
    '<td class="n">–</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td>–</td>';
  const mrows = [...keys].reverse().map((k) => {
    const label = `${MONTHS[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;
    const sofar = k === partialKey ? ' <em class="sofar">so far</em>' : "";
    const d = total.month_detail[k];
    if (!d || d.commits <= 0) return `<tr><td>${label}${sofar}</td>${DASH_ROW}</tr>`;
    const c = d.commits, ai = d.ai, mine = c - ai;
    // AI harnesses only: Unattributed is the absence of a line. Ranked by
    // the month's count, ties in all-time rank, cut at three.
    const rank = byCountDesc(total.by_harness).map(([h]) => h);
    const mix = Object.entries(d.harness)
      .filter(([h]) => h !== UNATTR)
      .sort(([a, x], [b, y]) => y - x || rank.indexOf(a) - rank.indexOf(b))
      .slice(0, 3)
      .map(([h, v]) => `${esc(h)} ${fixed(100 * v / c, 0)}%`).join(", ");
    return `<tr><td>${label}${sofar}</td><td class="n">${group(c)}</td>` +
      `<td class="n">${pc(ai, c)}</td><td class="n">${pc(d.ai_lines, d.lines)}</td>` +
      `<td class="n">${ai ? groupFixed0(d.ai_lines / ai) : "–"}</td><td class="n">${
        mine ? groupFixed0((d.lines - d.ai_lines) / mine) : "–"
      }</td>` +
      `<td>${mix}</td></tr>`;
  });
  // Unattributed is the commits without a line: its own neutral row.
  const unattr = total.commits - total.ai_commits;
  const unattrRow: RankRow[] = unattr > 0
    ? [{
      name: UNATTR,
      key: "unattr",
      count: unattr,
      share: `${pc(unattr, total.commits)} of all commits`,
      tip: `${UNATTR}: ${commits(unattr)}, ${pc(unattr, total.commits)} of all commits`,
    }]
    : [];
  const gen = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${
    pad2(now.getHours())
  }:${pad2(now.getMinutes())}`;
  const remoteChrome = chrome
    ? `\n${chrome.shortfall ? `<div class="receipt">${esc(chrome.shortfall)}</div>` : ""}`
    : "";
  // Harness colours for the page: one mapping feeds the share card, the
  // columns, the legend, the heatmap and the ranked cards.
  const palette = harnessPalette(pageHarnesses(total));
  // Ranked cards: bars scaled to the card's top value, share in tooltips.
  const byHarness: RankRow[] = [
    ...rankRows(total.by_harness, "harnesses", total.ai_commits, palette.keyOf),
    ...unattrRow,
  ];
  // Top models folds with By harness: a model whose harness sits in that
  // card's Other row joins Other here too, whatever the model's rank. With
  // six or fewer harnesses named nothing folds this way.
  const harnessNamed = rankNames(total.by_harness);
  const foldedHarnesses = new Set(
    harnessNamed.length > 6 ? harnessNamed.slice(5).map(([h]) => h) : [],
  );
  const topModels: RankRow[] = rankRows(
    total.by_harness_model,
    "models",
    total.ai_commits,
    (k) => palette.keyOf(k.slice(0, k.indexOf(" ("))),
    (m) => foldedHarnesses.has(m.slice(0, m.indexOf(" ("))),
  );
  const remoteStyles = chrome ? `.receipt{color:var(--mute);font-size:12px;margin:0}` : "";
  // The subtitle names the source: local checkouts, or GitHub in remote mode.
  const source = chrome
    ? "From the Co-Authored-By lines in commits on GitHub."
    : "From the Co-Authored-By lines in your commits.";
  // One definition of lines changed; GitHub mode states its own difference
  // inside it instead of in a footnote that could read as a contradiction.
  const lineNote = chrome
    ? "In GitHub mode, commits are counted on default branches only, and line counts come from GitHub itself, so they include lockfiles and other generated files that local mode filters out."
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI Contribution</title><style>
/* Chrome tokens: the page, ink, muted text, rules and tracks. Every colour
   that means something (card, families, harnesses) comes from the palette. */
:root{--bg:#f7f6f3;--ink:#1d1d1b;--mute:#6b6a66;--line:#e6e4de;--track:#efede8;${
    paletteVars(palette, "light")
  }}
@media (prefers-color-scheme:dark){:root{--bg:#151514;--ink:#ecebe7;--mute:#a09e98;--line:#2e2d2a;--track:#2a2926;${
    paletteVars(palette, "dark")
  }}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif}
main{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:12px;max-width:1080px;margin:0 auto;padding:28px 16px 48px}
main>*{grid-column:1/-1;min-width:0}h1{font-size:24px;margin:0 0 4px;letter-spacing:-.01em}
.mast{margin-bottom:10px}.sub{color:var(--mute);font-size:13px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute);margin:0 0 12px;font-weight:600}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.full{grid-column:1/-1}@media (min-width:760px){.half{grid-column:span 6}}
@media (min-width:1360px){main{max-width:min(1480px,calc(100vw - 48px));padding:32px 24px 56px}.lead{grid-column:span 5}.strip{grid-column:span 7}.half,.side{grid-column:span 4}}
.empty{padding:24px 26px;max-width:760px}.empty h2{text-transform:none;letter-spacing:0;font-size:18px;color:var(--ink);margin:0 0 8px}.empty p{margin:0;color:var(--mute);line-height:1.6;max-width:62ch}code{font-size:12.5px;background:var(--track);color:var(--ink);padding:1px 5px;border-radius:4px}
.k{font-size:28px;font-weight:650;letter-spacing:-.02em}.kl{color:var(--mute);font-size:12.5px}
.lead .k{font-size:44px;line-height:1.1;margin:4px 0 2px}.ld{color:var(--mute);font-size:13px}.la{color:var(--mute);font-size:12.5px}
.scap{display:flex;justify-content:flex-end;color:var(--mute);font-size:12px;margin-bottom:10px}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 16px}.tile+.tile{border-left:1px solid var(--line);padding-left:16px}
@media (max-width:759px){.tiles{grid-template-columns:1fr}.tile+.tile{border-left:0;border-top:1px solid var(--line);padding-left:0;padding-top:12px;margin-top:12px}}
.full{grid-column:1/-1}
.legend{display:flex;flex-wrap:wrap;gap:14px;margin-top:12px;font-size:12px;color:var(--mute)}.lg{display:inline-flex;align-items:center;gap:6px}
.sw{width:10px;height:10px;border-radius:2px;display:inline-block}
${FAMILY_RULES}
.stack{display:flex;height:12px;border-radius:6px;overflow:hidden;background:var(--track)}.seg{display:block;height:100%}
.srow{display:grid;grid-template-columns:110px 1fr;gap:10px;align-items:center;margin:8px 0;font-size:12.5px;color:var(--mute)}
.brow{display:grid;grid-template-columns:minmax(0,190px) minmax(0,1fr) 104px;gap:10px;align-items:center;margin:7px 0;font-size:13px}
@media (max-width:759px){.brow{grid-template-columns:minmax(0,2fr) minmax(0,1fr) auto;gap:8px}}
.blabel{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.btrack{height:10px;background:var(--track);border-radius:5px;overflow:hidden}
.bar,.bar2{display:block;height:100%;background:var(--hc,var(--h-${OTHER_KEY}));border-radius:5px}.bar,.bar2{min-width:2px}
.bval{text-align:right;font-variant-numeric:tabular-nums}
.rn{display:block;max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rn:focus-visible{white-space:normal;overflow:visible}
.ftab{margin-top:14px}.ftab td:first-child{white-space:nowrap}.ftab .sw{margin-right:8px;border-radius:3px}
table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;color:var(--mute);font-weight:600;font-size:12px;padding:6px 8px;border-bottom:1px solid var(--line)}
td{padding:7px 8px;border-bottom:1px solid var(--line)}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}td.sc{width:28%}@media (max-width:759px){.mwrap td.sc,.mwrap th.sc{display:none}}
.vh{${VH}}
/* A chart's data table sits in a native disclosure under its chart. Closed, the table keeps the visually hidden style above and stays in the accessibility tree.
Open, it shows as an ordinary table that scrolls sideways inside the card on a phone. The summary is a real, visible control of at least 24 px;
only the disclosure of the view on show appears in the monthly card. The summary keeps the browser's own disclosure marker: some screen
readers announce the open or closed state from it. */
.drow{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:6px 8px;margin-top:8px}
.drow>.data{min-width:0}.drow>.data[open]{flex:1 1 100%}
.data>summary{width:fit-content;margin:0 0 0 auto;padding:4px 10px;min-height:24px;font-size:12px;line-height:1.2;color:var(--mute);background:var(--card);border:1px solid var(--line);border-radius:8px;cursor:pointer}
.data>summary:hover{color:var(--ink);border-color:var(--mute)}.data>summary:focus-visible{outline:2px solid var(--ink);outline-offset:1px}
.data[open]>.vh{position:static;width:auto;height:auto;max-width:100%;margin-top:8px;overflow:auto;clip-path:none;white-space:normal}
.data[open] table{min-width:520px}
.hchart:has(#v-family:checked) .data[data-view=h],.hchart:has(#v-harness:checked) .data[data-view=f]{display:none}
.tw{overflow-x:auto;max-width:100%}.tw table{min-width:640px}.note{color:var(--mute);font-size:12px;margin-top:18px;line-height:1.6}.note p{margin:8px 0}.note p:last-child{margin:0}.note summary{cursor:pointer;color:var(--ink)}
${harnessColourRules(palette)}
.hs{background:var(--hc,var(--h-${OTHER_KEY}))}
[data-h=unknown]{--hc:var(--f-Unknown)}
.hseg{display:block;width:100%;height:var(--c);background:var(--hc,var(--h-${OTHER_KEY}));outline-offset:-2px}.cseg{display:block;width:100%;height:var(--c);outline-offset:-2px}.hseg:last-child,.cseg:last-child{border-radius:4px 4px 0 0}
.hseg[data-h=unknown],.lg[data-h=unknown] .hs{background:${HATCH},var(--track)}
.mwrap{overflow-x:auto}
/* The phone scroll sign: a 16 px fade from the card's right edge over the
   first column, on a wrapper around each scroller (a scroller's own
   pseudo-element would scroll away with its content). Pointer events pass
   through, so the copy button and the switch chips stay clickable. With no
   script it shows at phone width only, where content usually overflows;
   the page script sets data-canscroll on the wrapper to say whether more
   content sits to the right. */
.mfade{position:relative}.mfade::after{content:"";position:absolute;right:0;top:0;bottom:0;width:16px;background:linear-gradient(to right,transparent,var(--card));pointer-events:none}
@media (min-width:760px){.mfade::after{display:none}}
.mfade[data-canscroll="yes"]::after{display:block}.mfade[data-canscroll="no"]::after{display:none}
.cgrid{display:grid;gap:4px;height:216px}
.hcol{display:flex;flex-direction:column;align-items:center;container-type:inline-size}
.htot{font-size:11px;line-height:16px;color:var(--mute);max-width:100%;overflow:hidden;white-space:nowrap;font-variant-numeric:tabular-nums}
@container (max-width:42px){.htot{display:none}}
fieldset.views{position:relative;display:flex;flex-wrap:wrap;gap:6px;border:0;padding:0;margin:-2px 0 12px;min-width:0}
.chip{position:relative;display:inline-flex;align-items:center;min-width:24px;min-height:24px}
.views input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.views label{font-size:12px;line-height:1.2;color:var(--mute);cursor:pointer;padding:4px 11px;border:1px solid var(--line);border-radius:999px;min-height:24px}
.views input:checked+label{background:var(--track);color:var(--ink);border-color:var(--mute)}
.views input:focus-visible+label{outline:2px solid var(--ink);outline-offset:1px}
.view-f,.legend.lg-f{display:none}
.hchart:has(#v-family:checked) .view-h,.hchart:has(#v-family:checked) .legend.lg-h{display:none}
.hchart:has(#v-family:checked) .view-f{display:grid}.hchart:has(#v-family:checked) .legend.lg-f{display:flex}
.hbar{flex:1;width:70%;display:flex;flex-direction:column-reverse;justify-content:flex-start}
.hz{display:block;height:2px;width:100%;background:var(--line)}
.hfig{margin:0}.hch{height:200px}
.cgrid:focus-visible{outline:2px solid var(--ink);outline-offset:4px}.win{margin-left:auto;font-size:12px;color:var(--mute);white-space:nowrap;letter-spacing:0;text-transform:none;font-weight:400}
.hmonths{margin-bottom:6px;color:var(--mute)}.hmonths .hcl{font-size:11px;text-align:center;white-space:nowrap}
.hcol.partial .hbar{opacity:.55}.sofar{font-style:normal;font-size:11px;color:var(--mute);font-weight:400;margin-left:4px}
.tgl{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--mute);cursor:pointer}.hh{display:flex;justify-content:space-between;align-items:baseline;gap:12px;position:relative;padding-right:38px;margin-bottom:12px}.hh h2{margin:0;flex:1 1 auto;min-width:0}
.tgl input{position:absolute;opacity:0}.tk{width:28px;height:16px;border-radius:8px;background:var(--track);border:1px solid var(--line);position:relative}
.tk::after{content:"";position:absolute;top:2px;left:2px;width:10px;height:10px;border-radius:50%;background:var(--mute)}
.tgl input:checked+.tk::after{left:14px}.tgl input:focus-visible+.tk{outline:2px solid var(--ink)}
.hchart:has(#hshare:checked) .hseg,.hchart:has(#hshare:checked) .cseg{height:var(--s)}.hchart:has(#hshare:checked) .hbar{height:100%}
@media (prefers-reduced-motion:no-preference){.hseg,.cseg{transition:height 320ms ease-in-out}.tk::after{transition:left .2s ease}.sharebtn{transition:opacity .15s ease}.wbtn{transition:opacity .15s ease}}
@media (forced-colors:active){.hseg,.cseg,.hc{border:1px solid CanvasText}}
@media (hover:none){.wbtn,.sharebtn{opacity:1;pointer-events:auto}}
.hchart:has([data-h]:hover) [data-h]{opacity:.25}.hchart:has([data-h]:focus-visible) [data-h]{opacity:.25}
${harnessIsolate(palette)}
.hseg:hover,.hseg:focus-visible,.cseg:hover,.cseg:focus-visible{background:color-mix(in oklch,var(--hc) 80%,var(--ink))}
.lg em{font-style:normal;color:var(--ink);font-variant-numeric:tabular-nums}
.hmap{margin-top:16px}.hhead{font-size:12px;color:var(--mute);margin-bottom:6px}
.hrow{display:grid;gap:4px;margin:3px 0;align-items:center;font-size:12px;color:var(--mute)}
.hname{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hc{display:block;height:18px;border-radius:3px;background:var(--track)}
.hc.b1{background:color-mix(in oklch,var(--hc,var(--mute)) 25%,var(--card))}.hc.b2{background:color-mix(in oklch,var(--hc,var(--mute)) 50%,var(--card))}.hc.b3{background:color-mix(in oklch,var(--hc,var(--mute)) 75%,var(--card))}.hc.b4{background:var(--hc,var(--mute))}
.hless{display:flex;gap:3px;align-items:center;justify-content:flex-end;font-size:11px;color:var(--mute);margin-top:6px}.hless .hc{width:14px;height:14px}
.hless .hc{--hc:var(--mute)}
#htip{position:fixed;inset:auto;margin:0;border:1px solid var(--line);background:var(--card);color:var(--ink);padding:4px 8px;border-radius:6px;font-size:12px;pointer-events:none;white-space:nowrap}

.mast{position:relative}.mast h1{padding-right:36px}
${
    chrome
      ? `${remoteStyles}\n`
      : ""
  }.sharebtn{position:absolute;top:0;right:0;width:28px;height:28px;display:flex;align-items:center;justify-content:center;margin:0;padding:0;background:var(--card);border:1px solid var(--line);border-radius:8px;color:var(--mute);opacity:0;pointer-events:none;cursor:pointer}
.sharebtn[hidden]{display:none}.mast:hover .sharebtn,.sharebtn:focus-visible{opacity:1;pointer-events:auto}.mast:hover .sharebtn{transition-delay:.15s}.sharebtn:hover{color:var(--ink);border-color:var(--mute)}.sharebtn:focus-visible{opacity:1;pointer-events:auto;transition-delay:0s}.sharebtn:focus-visible{outline:2px solid var(--ink);outline-offset:1px}.sharebtn svg{width:16px;height:16px;display:block}
.sharemsg{position:absolute;top:34px;right:0;max-width:min(320px,100%);font-size:12px;line-height:1.45;color:var(--ink)}.sharemsg:not(:empty){border:1px solid var(--line);background:var(--card);padding:4px 8px;border-radius:6px}
.wcv{position:relative}
.wbtn{position:absolute;right:0;top:50%;transform:translateY(-50%);width:28px;height:28px;display:flex;align-items:center;justify-content:center;padding:0;background:var(--card);border:1px solid var(--line);border-radius:8px;color:var(--mute);opacity:0;pointer-events:none;cursor:pointer}
.wbtn[hidden]{display:none}.wcv:has(>.hh:hover) .wbtn,.wcv:has(>.hh:focus-within) .wbtn{opacity:1;pointer-events:auto;transition-delay:.15s}.wbtn:hover{opacity:1;pointer-events:auto;color:var(--ink);border-color:var(--mute)}.wcv .wbtn:focus-visible{opacity:1;pointer-events:auto;transition-delay:0s;outline:2px solid var(--ink);outline-offset:1px}.wbtn svg{width:16px;height:16px;display:block}
#wmsg{position:absolute;left:0;top:0;margin:0;max-width:320px;font-size:12px;line-height:1.45;color:var(--ink)}#wmsg:not(:empty){border:1px solid var(--line);background:var(--card);padding:4px 8px;border-radius:6px}
</style></head><body><main>
<header class="mast"><h1>AI Contribution</h1>
<button id="sharebtn" type="button" class="sharebtn" hidden aria-label="Copy summary as an image" title="Copy summary as an image">${COPY_ICON}</button>
<div id="sharemsg" class="sharemsg" role="status" aria-live="polite"></div>
<div class="sub">${source} Generated ${gen}.</div></header>${remoteChrome}
${
    total.commits > 0
      ? `${leadCard(total, keys, winRange, prevMonth)}
${stripCard(total, life)}
${commitsCard(total, palette, keys, partialKey, winRange)}
<div class="card full wcv">${
        widgetRow("Month by month", "month-by-month", winRange)
      }<div class="mfade"><div class="tw"><table><thead><tr><th scope="col">Month</th><th class="n" scope="col">Commits</th><th class="n" scope="col">AI by commits</th><th class="n" scope="col">AI by lines</th><th class="n" scope="col">Lines per AI commit</th><th class="n" scope="col">Lines per unattributed commit</th><th scope="col">Top harnesses (share of all commits)</th></tr></thead>
<tbody>${mrows.join("")}</tbody></table></div></div>
<div class="card side wcv">${
        widgetRow("Model family share: commits vs lines changed", "family-share", life)
      }
<div class="srow"><span>Commits</span>${stack(famCommits, total.commits)}</div>
<div class="srow"><span>Lines changed</span>${
        stack(total.lines_by_family, total.lines)
      }</div><table class="ftab"><thead><tr><th scope="col">Model family</th><th class="n" scope="col">Share of commits</th><th class="n" scope="col">Share of lines</th></tr></thead><tbody>${famRows}</tbody></table></div>
<div class="card half wcv">${widgetRow("By harness (AI commits)", "by-harness", life)}${
        rankedChart(
          byHarness,
          "bar",
          "By harness (AI commits)",
          `By harness (AI commits), all time ${life}`,
          "tbl-by-harness",
          "Harness",
        )
      }</div>
<div class="card half wcv">${widgetRow("Top models (AI commits)", "top-models", life)}${
        rankedChart(
          topModels,
          "bar2",
          "Top models (AI commits)",
          `Top models (AI commits), all time ${life}`,
          "tbl-top-models",
          "Model",
        )
      }</div>
<div class="card full wcv">${
        widgetRow("By repo", "by-repo", life)
      }<div class="mfade"><div class="tw"><table><thead><tr><th scope="col">Repo</th><th class="n" scope="col">Commits</th><th class="n" scope="col">AI by commits</th><th class="n" scope="col">AI by lines</th><th scope="col">Top harness</th><th scope="col">Model family mix</th></tr></thead>
<tbody>${repoRows.join("")}</tbody></table></div></div>`
      : `${leadCard(total, keys, winRange, prevMonth)}${emptyCard(!!chrome)}`
  }
<details class="note"><summary>Definitions</summary><p>An AI-assisted commit carries an AI co-author line. That doesn't mean the AI wrote every line. When a commit carries several, the first line names the primary harness.</p><p>Lines changed means added plus deleted, excluding lockfiles, binaries and any file changing more than ${
    group(BULK_FILE_LINES)
  } lines in one commit (generated files or data). ${lineNote}</p><p>The trailer decides: a commit is what its Co-Authored-By line says. Attributed means a recognized line. Unknown means a line is present but its harness or model was not recognized. Unattributed means no line. The utility never guesses.</p></details>
</main><span id="wmsg" role="status" aria-live="polite"></span><script type="application/json" id="sharedata">${
    JSON.stringify(shareCardData(total, now)).replaceAll("<", "\\u003c")
  }</script><script>${SHARE_SCRIPT}</script><script>${WIDGET_SCRIPT}</script></body></html>`;
}

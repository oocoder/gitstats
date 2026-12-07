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
const pc = (n: number, d: number): string =>
  n && d ? (100 * n / d < 1 ? "<1%" : `${fixed(100 * n / d, 0)}%`) : "0%";
/** Empty string for singular nouns: commit/commits. */
const s = (n: number): string => (n === 1 ? "" : "s");
const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);

function bars(
  d: Record<string, number>,
  denom: number,
  limit = 12,
  cls = "bar",
  attr?: (k: string) => string,
): string {
  return Object.entries(d).slice(0, limit).map(([k, v]) => {
    const w = denom ? 100 * v / denom : 0;
    return `<div class="brow"${attr ? ` data-h="${esc(attr(k))}"` : ""}>` +
      `<span class="blabel" title="${esc(k)}">${esc(k)}</span>` +
      `<span class="btrack"><span class="${cls}" style="width:${fixed(w, 1)}%"></span></span>` +
      `<span class="bval">${group(v)} <em>${pc(v, denom)}</em></span></div>`;
  }).join("\n");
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

const UNATTR = "Unattributed";
/** Harness -> CSS token (data-h value and --h-* var). Unlisted names get "x". */
const HKEY: Record<string, string> = {
  Claude: "claude",
  Codex: "codex",
  "Ollama/PI": "ollamapi",
  PI: "pi",
  Cursor: "cursor",
  DSF: "dsf",
  "pensi-agent": "pensi",
  "unknown tool": "unknown",
  [UNATTR]: "unattr",
};
const hKey = (h: string): string => HKEY[h] ?? "x";
const BUCKETS = [0, 1, 5, 20, 100];
const bucket = (n: number): number => BUCKETS.findLastIndex((b) => n >= b);

/** Harness-per-month stacked chart + heatmap. Tooltips: ONE shared
 * `<div popover="manual">` driven by delegated pointerover/focusin JS.
 * Chosen over popover="hint": hint mode is not yet in every stable engine
 * (could not confirm via MDN), while "manual" (Chrome 114+, Firefox 125+,
 * Safari 17+) has the same show/hide API and never light-dismisses. */
function harnessCards(
  total: Totals,
  keys: string[],
): string {
  const md = total.month_detail;
  const cnt = (m: string, h: string): number => md[m]?.harness?.[h] ?? 0;
  const seen = new Set<string>();
  for (const k of keys) for (const h of Object.keys(md[k]?.harness ?? {})) seen.add(h);
  const prim = Object.keys(total.by_harness);
  const order = [
    ...prim.filter((h) => seen.has(h)),
    ...[...seen].filter((h) => h !== UNATTR && !prim.includes(h)).sort(),
    ...(seen.has(UNATTR) ? [UNATTR] : []),
  ];
  // Legend counts are all-time (same numbers as the By harness bars); the
  // chart columns remain the windowed view, which is visually obvious.
  const tots: Record<string, number> = {};
  for (const h of order) {
    tots[h] = h === UNATTR ? total.commits - total.ai_commits : total.by_harness[h] ?? 0;
  }
  const mt = keys.map((k) => order.reduce((a, h) => a + cnt(k, h), 0));
  const peak = Math.max(1, ...mt);
  const cell = (h: string, t: string): string =>
    `data-h="${hKey(h)}" data-t="${esc(t)}" tabindex="0"`;
  const cols = keys.map((k, i) => {
    const segs = [...order].reverse().filter((h) => cnt(k, h)).map((h) => {
      const v = cnt(k, h);
      return `<span class="hseg" ${
        cell(h, `${k} · ${h}: ${v} commit${s(v)} (${pc(v, mt[i])})`)
      } style="--c:${fixed(100 * v / peak, 2)}%;--s:${fixed(100 * v / mt[i], 2)}%"></span>`;
    }).join("");
    return `<div class="hcol"><div class="hbar" data-t="${
      esc(`${k}: ${mt[i]} commit${s(mt[i])}`)
    }">${
      segs || `<span class="hz" tabindex="0" data-t="${k}: 0 commits"></span>`
    }</div><div class="clab">${k.slice(2).replaceAll("-", "/")}</div></div>`;
  }).join("");
  const legend = order.map((h) =>
    `<span class="lg" data-h="${hKey(h)}" tabindex="0"><span class="sw hs"></span>${esc(h)} <em>${
      group(tots[h] ?? 0)
    }</em></span>`
  ).join("");
  const rows = order.map((h) =>
    `<div class="hrow" style="grid-template-columns:96px repeat(${keys.length},minmax(14px,1fr))"><span class="hname lg" data-h="${
      hKey(h)
    }">${esc(h)}</span>${
      keys.map((k) => {
        const v = cnt(k, h);
        return `<span class="hc b${bucket(v)}" ${
          cell(h, `${k} · ${h}: ${v} ${v === 1 ? "commit" : "commits"}`)
        }></span>`;
      }).join("")
    }</div>`
  ).join("");
  return `<div class="card full hchart"><div class="hh"><h2>Harness usage per month</h2><label class="tgl"><input type="checkbox" id="hshare"><span class="tk"></span>Show as share of month</label></div>
<figure role="img" aria-label="Harness usage per month, stacked columns" class="hfig"><div class="chart hch">${cols}</div></figure>
<div class="legend">${legend}</div>
<div class="hmap"><div class="hhead">Commits per harness per month</div>${rows}
<div class="hless">Less <span class="hc b0"></span><span class="hc b1"></span><span class="hc b2"></span><span class="hc b3"></span><span class="hc b4"></span> More</div></div>
<div id="htip" popover="manual" role="tooltip"></div></div>
<script>(()=>{const t=document.getElementById("htip");if(!t)return;const s=e=>e.target.closest&&e.target.closest("[data-t]");
const on=e=>{const c=s(e);if(!c||!c.dataset.t){return}t.textContent=c.dataset.t;t.showPopover();const r=c.getBoundingClientRect(),w=t.offsetWidth;
t.style.left=Math.max(4,Math.min(r.left+r.width/2-w/2,innerWidth-w-4))+"px";t.style.top=Math.max(4,r.top-t.offsetHeight-6)+"px"};
const off=()=>{if(t.matches(":popover-open"))t.hidePopover()};
document.addEventListener("pointerover",e=>s(e)?on(e):off());document.addEventListener("focusin",e=>s(e)?on(e):off());
document.addEventListener("focusout",off)})()</script>`;
}

/** One bar segment on the share card. `color` is a CSS custom property name. */
export interface ShareSegment {
  label: string;
  pct: string;
  width: number;
  color: string;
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

const harnessColor = (key: string): string => key === "unknown" ? "--unknown" : `--h-${key}`;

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
  const commits = total.commits;
  const pctOf = Number.isFinite(total.ai_pct) ? total.ai_pct : 0;
  const hero = commits > 0 ? `${fixed(pctOf, 0)}%` : "0%";
  const heroLabel = "AI-assisted, by commits";
  // A weak scale line undermines the hero: show repos only when both numbers carry weight.
  const weak = commits < 10 || total.repos < 2;
  const scale = `${group(commits)} commit${s(commits)}` +
    (weak ? "" : ` · ${group(total.repos)} repos`);
  const ranked = Object.entries(total.by_harness).filter(([h, v]) => h !== UNATTR && v > 0);
  const topLine = ranked.length && total.ai_commits > 0
    ? `Top harness: ${ranked[0][0]}`
    : "No AI-assisted commits yet";
  const linesPct = Number.isFinite(total.ai_lines_pct) ? total.ai_lines_pct : 0;
  const linesLine = total.lines > 0
    ? `${group(total.lines)} line${s(total.lines)} changed, ${fixed(linesPct, 0)}% AI-assisted`
    : "0 lines changed";
  const segments: ShareSegment[] = [];
  if (commits > 0) {
    const add = (label: string, v: number, color: string): void => {
      if (v > 0) {
        segments.push({ label, pct: pc(v, commits), width: 100 * v / commits, color });
      }
    };
    const [a, b] = ranked;
    if (a) add(a[0], a[1], harnessColor(hKey(a[0])));
    if (b) add(b[0], b[1], harnessColor(hKey(b[0])));
    add("Other", Math.max(0, total.ai_commits - (a?.[1] ?? 0) - (b?.[1] ?? 0)), "--unknown");
  }
  const alt = `Share card. ${hero} ${heroLabel}. ${scale}. ${topLine}. ${linesLine}.`;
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

/** Inline script: draws the card on an offscreen 2x canvas, copies or downloads the PNG. */
const SHARE_SCRIPT = String
  .raw`(()=>{const d=document,$=i=>d.getElementById(i),j=$("share-data"),c=$("sc-copy"),l=$("sc-dl"),r=$("sc-status"),k=$("sc-ctl");
if(!j||!c||!l||!r||!k)return;let D;try{D=JSON.parse(j.textContent)}catch(e){return}
const W=1200,H=630,S=2,M=60,CW=W-2*M,FN="gitstats-card.png";
const draw=()=>{const cs=getComputedStyle(d.documentElement),v=n=>cs.getPropertyValue(n).trim()||cs.color,fam=getComputedStyle(d.body).fontFamily;
const cv=d.createElement("canvas");cv.width=W*S;cv.height=H*S;cv.setAttribute("role","img");cv.setAttribute("aria-label",D.alt);
const x=cv.getContext("2d");if(!x)return null;x.scale(S,S);x.textBaseline="alphabetic";
const rr=(a,b,w,h,q)=>{x.beginPath();x.moveTo(a+q,b);x.arcTo(a+w,b,a+w,b+h,q);x.arcTo(a+w,b+h,a,b+h,q);x.arcTo(a,b+h,a,b,q);x.arcTo(a,b,a+w,b,q);x.closePath()};
const put=(t,px,y,sp)=>{t.split(/(\d+)/).forEach(p=>{if(!p)return;
if(/^\d+$/.test(p)){const w=Math.max(...[..."0123456789"].map(g=>x.measureText(g).width));for(const g of p){x.fillText(g,px+(w-x.measureText(g).width)/2,y);px+=w}}
else if(sp){for(const g of p){x.fillText(g,px,y);px+=x.measureText(g).width+sp}}
else{x.fillText(p,px,y);px+=x.measureText(p).width}});return px};
x.fillStyle=v("--card");x.fillRect(0,0,W,H);
x.fillStyle=v("--mute");x.font="600 14px "+fam;put(D.brand,M,52,3);
x.fillStyle=v("--ink");x.font="700 130px "+fam;const hb=52+64+x.measureText("0").actualBoundingBoxAscent;put(D.hero,M,hb);
x.font="400 23px "+fam;const lb=hb+32+x.measureText("A").actualBoundingBoxAscent;put(D.heroLabel,M,lb);
x.fillStyle=v("--mute");x.font="400 20px "+fam;let y=lb+52;
[D.scale,D.topLine,D.linesLine].forEach(t=>{put(t,M,y);y+=36});
const by=y-36+40,BH=12;x.fillStyle=v("--track");rr(M,by,CW,BH,BH/2);x.fill();
x.save();rr(M,by,CW,BH,BH/2);x.clip();let px=M;
D.segments.forEach(g=>{const w=CW*g.width/100;x.fillStyle=v(g.color);x.fillRect(px,by,w,BH);px+=w});x.restore();
x.font="400 14px "+fam;let lx=M;const ly=by+BH+26;
D.segments.forEach((g,i)=>{if(i){x.fillStyle=v("--mute");lx=put(" · ",lx,ly)}
x.fillStyle=v(g.color);rr(lx,ly-10,10,10,2);x.fill();lx+=16;x.fillStyle=v("--mute");lx=put(g.label+" "+g.pct,lx,ly)});
x.font="400 13px "+fam;x.fillStyle=v("--mute");put(D.footer,M,H-40);return cv};
const blob=()=>new Promise((ok,no)=>{const cv=draw();if(!cv)return no(new Error("canvas"));cv.toBlob(b=>b?ok(b):no(new Error("png")),"image/png")});
const save=b=>{const u=URL.createObjectURL(b),a=d.createElement("a");a.href=u;a.download=FN;d.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};
const say=t=>{r.textContent=t};
const fall=p=>p.then(b=>{save(b);say("Couldn't reach the clipboard. Downloaded "+FN+" instead.")},()=>say("Couldn't make the image in this browser."));
k.hidden=false;
c.addEventListener("click",()=>{const p=blob();
if(!(navigator.clipboard&&navigator.clipboard.write&&window.ClipboardItem)){fall(p);return}
let it;try{it=new ClipboardItem({"image/png":p})}catch(e){fall(p);return}
navigator.clipboard.write([it]).then(()=>{say("Copied. Paste it anywhere.");c.textContent="Copied";setTimeout(()=>{c.textContent="Copy image"},2000)},()=>fall(p))});
l.addEventListener("click",e=>{e.preventDefault();blob().then(b=>{save(b);say("Downloaded "+FN+".")},()=>say("Couldn't make the image in this browser."))})})()`;

/** The share card preview plus its script-revealed controls. Works with JS off. */
function shareSection(card: ShareCard): string {
  const segs = card.segments.map((g) =>
    `<span class="seg" style="width:${fixed(g.width, 2)}%;background:var(${g.color})" title="${
      esc(`${g.label} ${g.pct}`)
    }"></span>`
  ).join("");
  const legend = card.segments.map((g) =>
    `<span class="lg"><span class="sw" style="background:var(${g.color})"></span>${
      esc(`${g.label} ${g.pct}`)
    }</span>`
  ).join("");
  const data = JSON.stringify(card).replaceAll("<", "\\u003c");
  return `<section class="card full share" aria-labelledby="sh-h"><h2 id="sh-h">Share card</h2>
<div class="shc"><div class="shb">${esc(card.brand)}</div><div class="shh">${
    esc(card.hero)
  }</div><div class="shl">${esc(card.heroLabel)}</div>
<p>${esc(card.scale)}</p><p>${esc(card.topLine)}</p><p>${esc(card.linesLine)}</p>
<div class="stack">${segs}</div><div class="legend">${legend}</div><div class="shf">${
    esc(card.footer)
  }</div></div>
<div class="shctl" id="sc-ctl" hidden><button type="button" id="sc-copy" class="shbtn">Copy image</button><a href="#" id="sc-dl" class="shbtn" download="gitstats-card.png">Download PNG</a></div>
<p id="sc-status" role="status" aria-live="polite"></p>
<script type="application/json" id="share-data">${data}</script>
<script>${SHARE_SCRIPT}</script></section>`;
}

/** Renders the HTML dashboard. Port of Python `render`. */
export function renderHtml(
  total: Totals,
  per: Record<string, Summary>,
  scope: string,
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
  // never older than 18 months back, but at least 6 columns wide.
  const firstData = bmKeys.length ? bmKeys.reduce((a, b) => (a < b ? a : b)) : end;
  const start = [firstData, shift(end, 17)].sort().pop() as string;
  const startPadded = start > shift(end, 5) ? shift(end, 5) : start;
  const keys: string[] = [];
  let cur = end;
  while (cur >= startPadded) {
    keys.push(cur);
    cur = prevMonth(cur);
  }
  const months = keys.map((
    k,
  ): [string, Record<string, number>] => [k, bm[k] ?? {}]);
  const peak = Math.max(...months.map(([, c]) => sum(c)));
  const cols = months.map(([m, c]) => {
    // by_month holds only AI family counts, so its sum is not the commit total;
    // month_detail is authoritative. Fall back for malformed inputs.
    const md = total.month_detail[m];
    const tot = md?.commits ?? sum(c);
    const segs = [...FAM_ORDER].reverse().filter((f) => c[f]).map((f) =>
      `<span class="cseg f-${famClass(f)}" style="height:${
        fixed(100 * (c[f] ?? 0) / peak, 2)
      }%" title="${m} · ${f}: ${c[f] ?? 0} commit${s(c[f] ?? 0)}"></span>`
    ).join("");
    const ai = md?.ai ?? (tot - (c["Unattributed"] ?? 0));
    const pct = tot ? pc(ai, tot) : "n/a";
    return `<div class="col"><div class="cbar" title="${
      tot ? `${m}: ${tot} commit${s(tot)}, ${pct} AI-assisted` : `${m}: no commits`
    }">${segs}</div>` +
      `<div class="clab">${
        m.slice(2).replaceAll("-", "/")
      }</div><div class="cpct">${pct}</div></div>`;
  });
  const famCommits: Record<string, number> = { ...total.by_family };
  famCommits["Unattributed"] = total.commits - total.ai_commits;
  const legend = FAM_ORDER.map((f) =>
    `<span class="lg"><span class="sw f-${famClass(f)}"></span>${f}</span>`
  ).join("");
  const repoRows = Object.entries(per).sort((a, b) => b[1].commits - a[1].commits)
    .map(([name, r]) => {
      const fc: Record<string, number> = { ...r.by_family };
      fc["Unattributed"] = r.commits - r.ai_commits;
      const top = Object.keys(r.by_harness)[0] ?? "n/a";
      return `<tr><td>${esc(name)}</td><td class="n">${group(r.commits)}</td><td class="n">${
        fixed(r.ai_pct, 0)
      }%</td>` +
        `<td class="n">${fixed(r.ai_lines_pct, 0)}%</td><td>${esc(top)}</td><td class="sc">${
          stack(fc, r.commits)
        }</td></tr>`;
    });
  const topH: [string, number] = Object.entries(total.by_harness)[0] ??
    ["n/a", 0];
  const mrows = Object.entries(total.month_detail).slice(-12).reverse().map(
    ([k, d]) => {
      const c = d.commits, ai = d.ai, mine = c - ai;
      const mix = Object.entries(d.harness).slice(0, 3)
        .map(([h, v]) => `${esc(h)} ${fixed(100 * v / c, 0)}%`).join(", ");
      const label = `${MONTHS[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;
      return `<tr><td>${label}</td><td class="n">${group(c)}</td>` +
        `<td class="n">${pc(ai, c)}</td><td class="n">${pc(d.ai_lines, d.lines)}</td>` +
        `<td class="n">${ai ? groupFixed0(d.ai_lines / ai) : "n/a"}</td><td class="n">${
          mine ? groupFixed0((d.lines - d.ai_lines) / mine) : "n/a"
        }</td>` +
        `<td>${mix}</td></tr>`;
    },
  );
  const gen = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${
    pad2(now.getHours())
  }:${pad2(now.getMinutes())}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI Contribution</title><style>
:root{--bg:#f7f6f3;--card:#fff;--ink:#1d1d1b;--mute:#6b6a66;--line:#e6e4de;--track:#efede8;
--anthropic:#d97757;--openai:#10a37f;--openweight:#5b7cfa;--google:#e3a008;--unknown:#a8a6a0;--human:#64748b}
@media (prefers-color-scheme:dark){:root{--bg:#151514;--card:#1f1f1d;--ink:#ecebe7;--mute:#a09e98;--line:#2e2d2a;--track:#2a2926;--human:#94a3b8;--unknown:#8c8984}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif}
main{max-width:1080px;margin:0 auto;padding:28px 16px 48px}h1{font-size:24px;margin:0 0 4px;letter-spacing:-.01em}
.sub{color:var(--mute);font-size:13px;margin-bottom:22px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute);margin:0 0 12px;font-weight:600}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.k{font-size:28px;font-weight:650;letter-spacing:-.02em}.kl{color:var(--mute);font-size:12.5px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}@media (max-width:760px){.grid2{grid-template-columns:1fr}}
.full{margin-bottom:12px}
.chart{display:flex;align-items:flex-end;gap:6px;height:200px;padding-top:8px;overflow-x:auto}
.col{flex:1 0 30px;display:flex;flex-direction:column;align-items:center;height:100%}
.cbar{flex:1;width:70%;display:flex;flex-direction:column-reverse;justify-content:flex-start}
.cseg{display:block;width:100%}.cbar .cseg:last-child{border-radius:4px 4px 0 0}
.clab{font-size:11px;color:var(--mute);margin-top:4px}.cpct{font-size:10.5px;color:var(--mute)}
.legend{display:flex;flex-wrap:wrap;gap:14px;margin-top:12px;font-size:12px;color:var(--mute)}.lg{display:inline-flex;align-items:center;gap:6px}
.sw{width:10px;height:10px;border-radius:2px;display:inline-block}
.f-Anthropic{background:var(--anthropic)}.f-OpenAI{background:var(--openai)}.f-Openweight{background:var(--openweight)}.f-Google{background:var(--google)}.f-Unknown{background:repeating-linear-gradient(135deg,var(--unknown) 0 3px,transparent 3px 6px),var(--track)}.f-Unattributed{background:var(--human)}
.stack{display:flex;height:12px;border-radius:6px;overflow:hidden;background:var(--track)}.seg{display:block;height:100%}
.srow{display:grid;grid-template-columns:110px 1fr;gap:10px;align-items:center;margin:8px 0;font-size:12.5px;color:var(--mute)}
.brow{display:grid;grid-template-columns:minmax(0,190px) 1fr 104px;gap:10px;align-items:center;margin:7px 0;font-size:13px}
.blabel{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.btrack{height:10px;background:var(--track);border-radius:5px;overflow:hidden}
.bar{display:block;height:100%;background:var(--hc,var(--anthropic));border-radius:5px}.bar2{display:block;height:100%;background:var(--hc,var(--openweight));border-radius:5px}.bar,.bar2{min-width:2px}
.bval{text-align:right;font-variant-numeric:tabular-nums}.bval em{color:var(--mute);font-style:normal;margin-left:4px}
table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;color:var(--mute);font-weight:600;font-size:12px;padding:6px 8px;border-bottom:1px solid var(--line)}
td{padding:7px 8px;border-bottom:1px solid var(--line)}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}td.sc{width:28%}
.tw{overflow-x:auto}.note{color:var(--mute);font-size:12px;margin-top:18px;line-height:1.6}.note p{margin:0 0 8px}.note p:last-child{margin:0}
:root{--h-claude:var(--anthropic);--h-codex:var(--openai);--h-ollamapi:var(--openweight);--h-pi:#4682b4;--h-cursor:#8b5cf6;--h-dsf:#14b8a6;--h-pensi:#f59e0b;--h-unattr:var(--human);--h-x:#c0709a}
.hs{background:var(--hc,var(--h-x))}
[data-h=claude]{--hc:var(--h-claude)}[data-h=codex]{--hc:var(--h-codex)}[data-h=ollamapi]{--hc:var(--h-ollamapi)}[data-h=pi]{--hc:var(--h-pi)}[data-h=cursor]{--hc:var(--h-cursor)}[data-h=dsf]{--hc:var(--h-dsf)}[data-h=pensi]{--hc:var(--h-pensi)}[data-h=unattr]{--hc:var(--h-unattr)}[data-h=x]{--hc:var(--h-x)}
[data-h=unknown]{--hc:var(--unknown)}
.hseg{display:block;width:100%;height:var(--c);background:var(--hc,var(--h-x));outline-offset:-2px}.hseg:last-child{border-radius:4px 4px 0 0}
.hseg[data-h=unknown],.lg[data-h=unknown] .hs{background:repeating-linear-gradient(135deg,var(--unknown) 0 3px,transparent 3px 6px),var(--track)}
.hcol{flex:1 0 30px;display:flex;flex-direction:column;align-items:center;height:100%}.hbar{flex:1;width:70%;display:flex;flex-direction:column-reverse;justify-content:flex-start}
.hz{display:block;height:2px;width:100%;background:var(--line)}
.hfig{margin:0}.hch{height:200px}
.tgl{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--mute);cursor:pointer}.hh{display:flex;justify-content:space-between;align-items:baseline}
.tgl input{position:absolute;opacity:0}.tk{width:28px;height:16px;border-radius:8px;background:var(--track);border:1px solid var(--line);position:relative}
.tk::after{content:"";position:absolute;top:2px;left:2px;width:10px;height:10px;border-radius:50%;background:var(--mute)}
.tgl input:checked+.tk::after{left:14px}.tgl input:focus-visible+.tk{outline:2px solid var(--openweight)}
.hchart:has(#hshare:checked) .hseg{height:var(--s)}.hchart:has(#hshare:checked) .hbar{height:100%}
@media (prefers-reduced-motion:no-preference){.hseg{transition:height .2s ease}.tk::after{transition:left .2s ease}}
.hchart:has([data-h]:hover) [data-h]{opacity:.25}.hchart:has([data-h]:focus-visible) [data-h]{opacity:.25}
.hchart:has([data-h=claude]:is(:hover,:focus-visible)) [data-h=claude],.hchart:has([data-h=codex]:is(:hover,:focus-visible)) [data-h=codex],.hchart:has([data-h=ollamapi]:is(:hover,:focus-visible)) [data-h=ollamapi],.hchart:has([data-h=pi]:is(:hover,:focus-visible)) [data-h=pi],.hchart:has([data-h=cursor]:is(:hover,:focus-visible)) [data-h=cursor],.hchart:has([data-h=dsf]:is(:hover,:focus-visible)) [data-h=dsf],.hchart:has([data-h=pensi]:is(:hover,:focus-visible)) [data-h=pensi],.hchart:has([data-h=unknown]:is(:hover,:focus-visible)) [data-h=unknown],.hchart:has([data-h=unattr]:is(:hover,:focus-visible)) [data-h=unattr],.hchart:has([data-h=x]:is(:hover,:focus-visible)) [data-h=x]{opacity:1}
.hseg:hover,.hseg:focus-visible{background:color-mix(in oklch,var(--hc) 80%,var(--ink))}
.lg em{font-style:normal;color:var(--ink);font-variant-numeric:tabular-nums}
.hmap{margin-top:16px;overflow-x:auto}.hhead{font-size:12px;color:var(--mute);margin-bottom:6px}
.hrow{display:grid;gap:3px;margin:3px 0;align-items:center;font-size:12px;color:var(--mute);min-width:480px}
.hname{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hc{display:block;aspect-ratio:1;border-radius:3px;min-height:14px;background:var(--track)}
.hc.b1{background:color-mix(in oklch,var(--hc,var(--mute)) 25%,var(--card))}.hc.b2{background:color-mix(in oklch,var(--hc,var(--mute)) 50%,var(--card))}.hc.b3{background:color-mix(in oklch,var(--hc,var(--mute)) 75%,var(--card))}.hc.b4{background:var(--hc,var(--mute))}
.hless{display:flex;gap:3px;align-items:center;justify-content:flex-end;font-size:11px;color:var(--mute);margin-top:6px}.hless .hc{width:14px;min-height:0;aspect-ratio:1}
.hless .hc{--hc:var(--mute)}
#htip{position:fixed;inset:auto;margin:0;border:1px solid var(--line);background:var(--card);color:var(--ink);padding:4px 8px;border-radius:6px;font-size:12px;pointer-events:none;white-space:nowrap}
.shc{max-width:600px;border:1px solid var(--line);border-radius:12px;padding:24px 28px;font-variant-numeric:tabular-nums}
.shb{font-size:12px;font-weight:600;letter-spacing:.2em;color:var(--mute)}.shh{font-size:64px;font-weight:700;line-height:1;margin-top:28px;letter-spacing:-.02em}
.shl{font-size:16px;margin:12px 0 16px}.shc p{margin:0 0 4px;color:var(--mute)}.shc .stack{margin-top:20px}
.shf{font-size:12px;color:var(--mute);margin-top:20px}.shctl{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}.shctl[hidden]{display:none}
.shbtn{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:6px 14px;cursor:pointer;text-decoration:none}
.shbtn:hover{background:var(--track)}.shbtn:focus-visible{outline:2px solid var(--openweight);outline-offset:2px}#sc-status{min-height:1.45em;margin:8px 0 0;font-size:12.5px;color:var(--mute)}
</style></head><body><main>
<h1>AI Contribution</h1>
<div class="sub">Your commits, grouped by the <code>Co-Authored-By: &lt;harness&gt; (&lt;model&gt;)</code> line each one carries. A harness is the agent you paired with: Claude, Codex, pi. · ${
    esc(scope)
  } · generated ${gen}</div>
<div class="kpis">
<div class="card"><div class="k">${
    group(total.commits)
  }</div><div class="kl">commits across ${total.repos} repos</div></div>
<div class="card"><div class="k">${
    fixed(total.ai_pct, 0)
  }%</div><div class="kl">AI-assisted, by commits (${group(total.ai_commits)} commits; ${
    group(total.inferred)
  } inferred from logs)</div></div>
<div class="card"><div class="k">${
    fixed(total.ai_lines_pct, 0)
  }%</div><div class="kl">AI-assisted, by lines changed (${group(total.lines)} lines)</div></div>
<div class="card"><div class="k">${esc(topH[0])}</div><div class="kl">top harness · ${
    pc(topH[1], total.ai_commits)
  } of AI-assisted commits</div></div>
</div>
${shareSection(shareCardData(total, now))}
<div class="card full"><h2>Commits per month by model family</h2><div class="chart">${
    cols.join("")
  }</div><div class="legend">${legend}</div></div>
${harnessCards(total, keys)}
<div class="card full"><h2>Month by month</h2><div class="tw"><table><thead><tr><th>Month</th><th class="n">Commits</th><th class="n">AI by commits</th><th class="n">AI by lines</th><th class="n">Lines per AI commit</th><th class="n">Lines per unattributed commit</th><th>Top harnesses (share of all commits)</th></tr></thead>
<tbody>${mrows.join("")}</tbody></table></div>
<div class="note" style="margin-top:12px"><p><b>How to read it.</b></p><p>AI by commits is how often you delegate. AI by lines is how much of the changed code flows through agents.
</p><p>An unattributed commit has no co-author line and no surviving log match. It is one of three things: your own hand edit, an agent whose log expired, or a harness that never wrote the line. Claude Code keeps logs about 30 days. Your prompts to agents never appear in git.
</p><p>When AI lines run above AI commits and unattributed shrinks, agents are building and you're steering. Compare month to month. The lifetime totals above can't show a trend.</p></div></div>
<div class="card full"><h2>Model family share: commits vs lines changed</h2>
<div class="srow"><span>Commits</span>${stack(famCommits, total.commits)}</div>
<div class="srow"><span>Lines changed</span>${
    stack(total.lines_by_family, total.lines)
  }</div><div class="legend">${legend}</div></div>
<div class="grid2">
<div class="card"><h2>By harness (AI commits)</h2>${
    bars(total.by_harness, total.ai_commits, 12, "bar", (h) => hKey(h))
  }</div>
<div class="card"><h2>Top models (AI commits)</h2>${
    bars(
      total.by_harness_model,
      total.ai_commits,
      12,
      "bar2",
      (k) => hKey(k.slice(0, k.indexOf(" ("))),
    )
  }</div>
</div>
<div class="card full"><h2>By repo</h2><div class="tw"><table><thead><tr><th>Repo</th><th class="n">Commits</th><th class="n">AI by commits</th><th class="n">AI by lines</th><th>Top harness</th><th>Model family mix</th></tr></thead>
<tbody>${repoRows.join("")}</tbody></table></div></div>
<div class="note"><p><b>Definitions.</b></p><p>An AI-assisted commit carries an AI co-author line. That doesn't mean the AI wrote every line. When a commit carries several, the first line names the primary harness.</p><p>Lines changed means added plus deleted, excluding lockfiles, binaries and any file changing more than ${
    group(BULK_FILE_LINES)
  } lines in one commit (generated files or data).</p><p>Inferred commits had a missing or unknown label. Their harness and model come from the agent's own session logs. The index rebuilds on every run.</p><p>Unknown means no label and no log evidence. It shrinks as new commits follow the convention. See the note under Month by month for unattributed commits.</p></div>
</main></body></html>`;
}

/** Port of `summarize` from the Python `git-ai-stats`. Pure, no I/O. */
import { family } from "./classify.ts";
import type { CommitRow, MonthDetail, Summary } from "./types.ts";

/** Python `collections.Counter` subset; a Map keeps first-insertion order. */
class Counter {
  readonly m = new Map<string, number>();
  add(key: string, n = 1): void {
    this.m.set(key, (this.m.get(key) ?? 0) + n);
  }
  /** Missing keys read as 0 without being inserted, like Counter.__getitem__. */
  get(key: string): number {
    return this.m.get(key) ?? 0;
  }
  total(): number {
    let s = 0;
    for (const v of this.m.values()) s += v;
    return s;
  }
  /** dict(c): insertion order. */
  toObject(): Record<string, number> {
    return Object.fromEntries(this.m);
  }
  /** dict(c.most_common()): count descending, ties in insertion order (stable sort). */
  mostCommon(): Record<string, number> {
    return Object.fromEntries([...this.m].sort((a, b) => b[1] - a[1]));
  }
}

/**
 * Python 3 `round(value, digits)`: rounds the exact binary value of the
 * double, half-to-even only on an exact tie (so 0.25 -> 0.2, 0.35 -> 0.3).
 * `toFixed(100)` yields the exact decimal expansion in V8.
 */
export function pythonRound(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value;
  const neg = value < 0;
  const [intPart, frac = ""] = Math.abs(value).toFixed(100).split(".");
  const kept = frac.slice(0, digits);
  const next = frac.charAt(digits);
  const rest = frac.slice(digits + 1);
  let n = BigInt(intPart + kept);
  const lastEven = n % 2n === 0n;
  if (next > "5" || (next === "5" && (/[1-9]/.test(rest) || !lastEven))) n++;
  const r = Number(n) / 10 ** digits;
  return neg ? -r : r;
}

function byKey<V>(m: Map<string, V>): [string, V][] {
  return [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

interface DetailAcc {
  commits: number;
  ai: number;
  lines: number;
  ai_lines: number;
  harness: Counter;
}

/** Aggregate analyzed commits into the report Summary (Python dict key order). */
export function summarize(rows: readonly CommitRow[]): Summary {
  const total = rows.length;
  const aiCommits = rows.filter((r) => r.ai.length > 0).length;
  const tools = new Counter();
  const models = new Counter();
  const fams = new Counter();
  const linesFam = new Counter();
  const months = new Map<string, Counter>();
  const detail = new Map<string, DetailAcc>();
  const inferred = rows.filter((r) => r.inferred).length;
  for (const { ai, month, lines: n } of rows) {
    let mo = months.get(month);
    if (!mo) months.set(month, mo = new Counter());
    let dm = detail.get(month);
    if (!dm) {
      detail.set(
        month,
        dm = {
          commits: 0,
          ai: 0,
          lines: 0,
          ai_lines: 0,
          harness: new Counter(),
        },
      );
    }
    dm.commits += 1;
    dm.lines += n;
    if (ai.length === 0) {
      mo.add("Unattributed");
      linesFam.add("Unattributed", n);
      dm.harness.add("Unattributed");
      continue;
    }
    const [t, m] = ai[0]; // first AI co-author = primary
    const f = family(t, m);
    tools.add(t);
    models.add(`${t} (${m})`);
    fams.add(f);
    mo.add(f);
    linesFam.add(f, n);
    dm.ai += 1;
    dm.ai_lines += n;
    dm.harness.add(t === "PI" ? "Ollama/PI" : t);
  }
  const linesTotal = linesFam.total();
  const linesAi = linesTotal - linesFam.get("Unattributed");
  return {
    commits: total,
    ai_commits: aiCommits,
    inferred,
    ai_pct: total ? pythonRound(100 * aiCommits / total, 1) : 0.0,
    lines: linesTotal,
    ai_lines: linesAi,
    ai_lines_pct: linesTotal ? pythonRound(100 * linesAi / linesTotal, 1) : 0.0,
    by_family: fams.mostCommon(),
    by_harness: tools.mostCommon(),
    by_harness_model: models.mostCommon(),
    lines_by_family: linesFam.mostCommon(),
    by_month: Object.fromEntries(
      byKey(months).map(([k, v]) => [k, v.toObject()]),
    ),
    month_detail: Object.fromEntries(
      byKey(detail).map(([k, v]): [string, MonthDetail] => [k, {
        commits: v.commits,
        ai: v.ai,
        lines: v.lines,
        ai_lines: v.ai_lines,
        harness: v.harness.mostCommon(),
      }]),
    ),
  };
}

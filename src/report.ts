import type { Summary } from "./types.ts";

/**
 * Python-style `format(x, f".{digits}f")`: round-half-even on the exact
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

/** Python `str(float)` for the one-decimal percentages in a Summary. */
function pyFloat(x: number): string {
  return Number.isInteger(x) ? `${x}.0` : String(x);
}

/** Port of Python `pct`: count plus its share of `d`, count only when `d` is 0. */
export function pct(n: number, d: number): string {
  const count = String(n).padStart(5);
  return d ? `${count} (${fixed(100 * n / d, 1).padStart(4)}%)` : count;
}

/** Port of Python `show`; returns the text without a trailing newline. */
export function renderTextReport(title: string, s: Summary): string {
  const out: string[] = [
    `== ${title}: ${s.commits} commits, ${s.ai_commits} AI co-authored (${
      pyFloat(s.ai_pct)
    }%); lines changed ${group(s.lines)}, AI ${pyFloat(s.ai_lines_pct)}%`,
  ];
  const sections: [Record<string, number>, string][] = [
    [s.by_family, "family"],
    [s.by_harness, "harness"],
    [s.by_harness_model, "harness (model)"],
  ];
  for (const [data, label] of sections) {
    const entries = Object.entries(data);
    if (entries.length === 0) continue;
    out.push(`  by ${label}  (share of AI commits)`);
    for (const [k, v] of entries) {
      out.push(`    ${k.padEnd(42)} ${pct(v, s.ai_commits)}`);
    }
  }
  return out.join("\n");
}

/** Attribution as [harness, model], already canonical (canon applied). */
export type Attribution = readonly [string, string];

/** One analyzed commit; ai[0] is the primary attribution. */
export interface CommitRow {
  sha: string;
  ai: Attribution[];
  month: string; // YYYY-MM
  lines: number;
  inferred: boolean;
}

export interface MonthDetail {
  commits: number;
  ai: number;
  lines: number;
  ai_lines: number;
  harness: Record<string, number>;
}

export interface Summary {
  commits: number;
  ai_commits: number;
  inferred: number;
  ai_pct: number;
  lines: number;
  ai_lines: number;
  ai_lines_pct: number;
  by_family: Record<string, number>;
  by_harness: Record<string, number>;
  by_harness_model: Record<string, number>;
  lines_by_family: Record<string, number>;
  by_month: Record<string, Record<string, number>>;
  month_detail: Record<string, MonthDetail>;
}

/** Totals plus repo count (set by main after summarize). */
export interface Totals extends Summary {
  repos: number;
}

/** One file changing more than this in a commit = generated/data, ignored. */
export const BULK_FILE_LINES = 5000;

import type { Attribution, CommitRow } from "./types.ts";
import { canon, classifyCoAuthor } from "./classify.ts";

/** Git data needed to classify one commit, before author filtering. */
export interface RawCommit {
  sha: string;
  email: string;
  month: string;
  body: string;
  lines: number;
}

const BOT_HARNESS = new Map([[
  String.raw`dsf@noreply\.pensi\.work|dsf-general-resolver@(localhost|invalid)`,
  "DSF",
]]);
const TRAILER = /co-authored-by:\s*([^<\n]*?)\s*<([^>]*)>/gi;

/** Apply the deterministic trailer classifier to one raw commit. */
export function analyzeCommit(
  raw: RawCommit,
  authorRegex: RegExp,
): CommitRow | null {
  authorRegex.lastIndex = 0;
  if (!authorRegex.test(raw.email)) return null;
  const ai: Attribution[] = [];
  TRAILER.lastIndex = 0;
  for (const match of raw.body.matchAll(TRAILER)) {
    const classified = classifyCoAuthor(match[1], match[2]);
    if (classified) ai.push(canon(...classified));
  }
  if (ai.length === 0) {
    for (const [pattern, harness] of BOT_HARNESS) {
      if (new RegExp(`^(?:${pattern})$`, "i").test(raw.email)) {
        ai.push([harness, "unknown model"]);
      }
    }
  }
  return { sha: raw.sha, ai, month: raw.month, lines: raw.lines };
}

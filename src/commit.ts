import type { Attribution, CommitRow } from "./types.ts";
import { canon, classifyCoAuthor } from "./classify.ts";
import type { SessionIndex } from "./index.ts";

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
const WEAK = new Set([
  "unknown tool\0unknown model",
  "Codex\0unknown model",
  "PI\0unknown model",
  "Ollama/PI\0unknown model",
]);

/** Apply the existing local classifier to one raw commit. */
export function analyzeCommit(
  raw: RawCommit,
  authorRegex: RegExp,
  index: SessionIndex,
): CommitRow | null {
  authorRegex.lastIndex = 0;
  if (!authorRegex.test(raw.email)) return null;
  const ai: Attribution[] = [];
  TRAILER.lastIndex = 0;
  for (const match of raw.body.matchAll(TRAILER)) {
    const classified = classifyCoAuthor(match[1], match[2]);
    if (classified) ai.push(canon(...classified));
  }
  let inferred = false;
  const weak = ai.length > 0 &&
    (WEAK.has(`${ai[0][0]}\0${ai[0][1]}`) || ai[0][0] === "unknown tool");
  if (ai.length === 0 || weak) {
    const hit = index.lookup(raw.sha, raw.body.split("\n", 1)[0]);
    if (
      hit &&
      (ai.length === 0 || ai[0][0] === "unknown tool" ||
        ai[0][0] === hit[0] ||
        (ai[0][0].endsWith("PI") && hit[0].endsWith("PI")))
    ) {
      ai.unshift(hit);
      inferred = true;
    }
  }
  if (ai.length === 0) {
    for (const [pattern, harness] of BOT_HARNESS) {
      if (new RegExp(`^(?:${pattern})$`, "i").test(raw.email)) {
        ai.push([harness, "unknown model"]);
      }
    }
  }
  return { sha: raw.sha, ai, month: raw.month, lines: raw.lines, inferred };
}

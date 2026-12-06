/**
 * Co-author classification: port of norm_model / classify / canon / family
 * from the Python `git-ai-stats`. Pure, no I/O.
 *
 * Patterns are copied verbatim from the Python source and translated by
 * `pyRe` so they behave like Python's `re` on str patterns:
 * - `s` (dotAll): Python `.` matches everything except `\n`; JS `.` also
 *   skips `\r`, U+2028 and U+2029. Inputs never contain `\n`, so dotAll
 *   gives Python's `.` exactly.
 * - `u` + `i`: Unicode simple case folding, like `re.I` (e.g. U+212A KELVIN
 *   SIGN matches `k`).
 * - `\s`, `\S`, `\d`, `\b` are Unicode-aware in Python and ASCII-ish in JS,
 *   so they are rewritten to explicit Unicode classes.
 */

/** Characters for which Python's `str.isspace()` (and `\s`) is true. */
const PY_SPACE =
  "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const PY_SPACE_SET = new Set(
  "\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0                　",
);
const PY_WORD = "[\\p{L}\\p{N}_]";

type Mode = "fullmatch" | "match" | "search";

/** Compile a Python regex pattern as a JS RegExp with matching semantics. */
function pyRe(
  pattern: string,
  mode: Mode,
  ignoreCase = false,
  global = false,
): RegExp {
  const body = pattern.replace(/\\(.)/gsu, (_, c: string) => {
    switch (c) {
      case "s":
        return `[${PY_SPACE}]`;
      case "S":
        return `[^${PY_SPACE}]`;
      case "d":
        return "\\p{Nd}";
      case "b":
        return `(?:(?<=${PY_WORD})(?!${PY_WORD})|(?<!${PY_WORD})(?=${PY_WORD}))`;
      default:
        return `\\${c}`;
    }
  });
  const src = mode === "fullmatch"
    ? `^(?:${body})$`
    : mode === "match"
    ? `^(?:${body})`
    : body;
  return new RegExp(src, `su${ignoreCase ? "i" : ""}${global ? "g" : ""}`);
}

/** Python `str.strip(chars)`; no chars = Python whitespace. */
function pyStrip(s: string, chars?: string): string {
  const drop = (c: string): boolean =>
    chars === undefined ? PY_SPACE_SET.has(c) : chars.includes(c);
  const cs = [...s];
  let i = 0;
  let j = cs.length;
  while (i < j && drop(cs[i])) i++;
  while (j > i && drop(cs[j - 1])) j--;
  return cs.slice(i, j).join("");
}

// norm_model
const RE_1M = pyRe(String.raw`\s*\(1M context\)`, "search", true, true);
const RE_SESSION = pyRe(String.raw`,\s*session\s+\S+`, "search", true, true);
const RE_CLOUD = pyRe(String.raw`:cloud$`, "search", true, true);
const RE_OLLAMA_PREFIX = pyRe(String.raw`^ollama/`, "search", true, true);
const RE_CLAUDE_PREFIX = pyRe(String.raw`^claude\s+`, "search", true, true);

// classify
const RE_IGNORED = pyRe(String.raw`your name|alex`, "fullmatch", true);
const RE_UNEXPANDED = pyRe(String.raw`\$\{`, "search");
const RE_CODEX_LABEL = pyRe(
  String.raw`(?:openai\s+)?codex\s+(.+)|(.+?)\s+codex|openai codex`,
  "fullmatch",
  true,
);
const RE_TOOL_MODEL = pyRe(String.raw`(.+?)\s*\((.+)\)`, "fullmatch");
const RE_1M_CONTEXT = pyRe(String.raw`1M context`, "search", true);
const RE_OLLAMA = pyRe(String.raw`ollama`, "fullmatch", true);
const RE_CLAUDE = pyRe(String.raw`claude`, "fullmatch", true);
const RE_ANTHROPIC_NAME = pyRe(
  String.raw`(claude|opus|sonnet|haiku|fable)\b`,
  "match",
  true,
);
const RE_CODEX = pyRe(String.raw`codex`, "fullmatch", true);
const RE_GPT = pyRe(String.raw`gpt-`, "match", true);
const RE_PI_SWARM = pyRe(String.raw`pi-swarm`, "fullmatch", true);
const RE_PI = pyRe(String.raw`pi|pi-warm`, "fullmatch", true);
const RE_CURSOR = pyRe(String.raw`cursor`, "fullmatch", true);
const RE_DSF = pyRe(String.raw`dark-software-fab|dsf`, "fullmatch", true);
const RE_PENSI_AGENT = pyRe(String.raw`pensi-agent`, "fullmatch", true);
const RE_UNKNOWN = pyRe(String.raw`unknown`, "fullmatch", true);
const RE_OPEN_WEIGHT_NAME = pyRe(
  String
    .raw`(deepseek|glm|qwen|kimi|llama|gpt-oss|mistral|gemma|minimax|devstral|nemotron|phi)`,
  "match",
  true,
);

// canon
const OPEN_WEIGHT = String
  .raw`deepseek|glm|qwen|kimi|llama|gpt-oss|mistral|gemma|minimax|devstral|nemotron|phi`;
const RE_OPEN_WEIGHT = pyRe(OPEN_WEIGHT, "search");
const RE_GPT_VARIANT = pyRe(String.raw`-([a-z]+)$`, "search", false, true);

// family
const RE_FAM_ANTHROPIC = pyRe(
  String.raw`opus|sonnet|haiku|fable|claude`,
  "search",
);
const RE_FAM_GPT_OSS = pyRe(String.raw`gpt-oss`, "search");
const RE_FAM_OPENAI = pyRe(String.raw`gpt|codex|\bo\d`, "search");
const RE_FAM_GOOGLE = pyRe(String.raw`gemini`, "search");
const RE_FAM_OPEN_WEIGHT = pyRe(
  String
    .raw`deepseek|glm|qwen|kimi|llama|mistral|gemma|minimax|devstral|nemotron|phi`,
  "search",
);

/** Strip context/session/provider decorations from a raw model label. */
export function normModel(m: string): string {
  m = pyStrip(m.replace(RE_1M, ""));
  m = m.replace(RE_SESSION, ""); // "glm-5.3, session 01a..." -> "glm-5.3"
  m = m.replace(RE_CLOUD, ""); // ollama cloud tag
  m = m.replace(RE_OLLAMA_PREFIX, "");
  m = m.replace(RE_CLAUDE_PREFIX, "");
  return m || "unknown model";
}

/** Return [tool, model], or null for human / ignored co-authors. */
export function classifyCoAuthor(
  name: string,
  email: string,
): [string, string] | null {
  const n = pyStrip(name);
  const e = email.toLowerCase();
  if (RE_IGNORED.test(n) || e === "you@example.com") return null;
  if (RE_UNEXPANDED.test(n)) return ["pi-swarm", "unknown model"]; // unexpanded ${PI_MODEL}
  let m = RE_CODEX_LABEL.exec(n);
  if (m) { // "Codex gpt-6.1-sol", "GPT-5.6 Codex"
    const raw = pyStrip(
      pyStrip(pyStrip(m[1] || m[2] || "unknown model"), "()"),
    );
    const model = normModel(raw || "unknown model");
    return [
      "Codex",
      model.toLowerCase() === "openai" ? "unknown model" : model,
    ];
  }
  m = RE_TOOL_MODEL.exec(n); // new format: Tool (model)
  if (m && !RE_1M_CONTEXT.test(m[2])) {
    let tool = pyStrip(m[1]);
    const model = pyStrip(m[2]);
    if (RE_OLLAMA.test(tool)) tool = "pi";
    if (RE_CLAUDE.test(tool)) tool = "Claude Code";
    return [tool, normModel(model)];
  }
  if (e.endsWith("anthropic.com") || RE_ANTHROPIC_NAME.test(n)) {
    const model = normModel(n);
    return [
      "Claude Code",
      model.toLowerCase() === "claude" ? "unknown model" : model,
    ];
  }
  if (RE_CODEX.test(n) || e.includes("openai.com")) {
    return ["Codex", "unknown model"];
  }
  if (RE_GPT.test(n)) {
    // verified 2026-11-20: every log-matched GPT-* commit was made by Codex
    return ["Codex", normModel(n)];
  }
  if (RE_PI_SWARM.test(n)) return ["pi-swarm", "unknown model"];
  if (RE_PI.test(n) || e.endsWith("pi.dev")) return ["pi", "unknown model"];
  if (RE_CURSOR.test(n)) return ["Cursor", "unknown model"];
  if (RE_DSF.test(n)) return ["DSF", "unknown model"];
  if (RE_PENSI_AGENT.test(n)) return ["pensi-agent", "unknown model"];
  if (RE_UNKNOWN.test(n)) return ["unknown tool", "unknown model"];
  if (RE_OPEN_WEIGHT_NAME.test(n)) {
    // open-weight models here only ever ran through pi / pi-swarm
    return ["pi", normModel(n)];
  }
  if (e.endsWith("pensi.work")) return ["unknown tool", n || "unknown model"];
  return null; // a human co-author
}

/** Map to the current convention: <harness> (<model>), model lowercase. */
export function canon(tool: string, model: string): [string, string] {
  model = pyStrip(model).toLowerCase();
  if (model.startsWith("gpt-")) model = model.replace(RE_GPT_VARIANT, " $1"); // gpt-6.1-sol -> gpt-6.1 sol
  const t = pyStrip(tool).toLowerCase();
  if (t === "claude code" || t === "claude") tool = "Claude";
  else if (t === "codex") tool = "Codex";
  else if (t === "cursor") tool = "Cursor";
  else if (t === "pi" || t === "pi-swarm" || t === "ollama/pi") {
    tool = t !== "pi" || RE_OPEN_WEIGHT.test(model) ? "Ollama/PI" : "PI";
  }
  return [tool, model];
}

/** Model family for a (tool, model) attribution. */
export function family(tool: string, model: string): string {
  const s = `${tool} ${model}`.toLowerCase();
  if (RE_FAM_ANTHROPIC.test(s)) return "Anthropic";
  if (RE_FAM_GPT_OSS.test(s)) return "Open-weight";
  if (RE_FAM_OPENAI.test(s)) return "OpenAI";
  if (RE_FAM_GOOGLE.test(s)) return "Google";
  if (RE_FAM_OPEN_WEIGHT.test(s)) return "Open-weight";
  return "Unknown";
}

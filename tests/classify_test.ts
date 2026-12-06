import { assertEquals } from "jsr:@std/assert@^1";
import { canon, classifyCoAuthor, family, normModel } from "../src/classify.ts";

type Case = [name: string, email: string, want: [string, string] | null];

function check(cases: Case[]): void {
  for (const [name, email, want] of cases) {
    assertEquals(classifyCoAuthor(name, email), want, `${name} <${email}>`);
  }
}

Deno.test("classifyCoAuthor: Codex label forms", () => {
  check([
    ["Codex gpt-6.1-sol", "noreply@openai.com", ["Codex", "gpt-6.1-sol"]],
    ["GPT-5.6 Codex", "x@y.z", ["Codex", "GPT-5.6"]],
    ["openai codex", "noreply@openai.com", ["Codex", "unknown model"]],
    ["Codex OpenAI", "x@x", ["Codex", "unknown model"]],
    ["Codex ()", "x@x", ["Codex", "unknown model"]],
    ["OpenAI Codex (gpt-6.2 astra)", "x@x", ["Codex", "gpt-6.2 astra"]],
    ["Codex", "x@x", ["Codex", "unknown model"]],
    ["Someone", "bot@openai.com", ["Codex", "unknown model"]],
  ]);
});

Deno.test("classifyCoAuthor: Tool (model) form", () => {
  check([
    ["Claude (opus 5.5)", "noreply@anthropic.com", ["Claude Code", "opus 5.5"]],
    ["claude (fable 6.1)", "x@x", ["Claude Code", "fable 6.1"]],
    ["Claude Code (claude opus 4.1)", "x@x", ["Claude Code", "opus 4.1"]],
    ["ollama (qwen3-coder:cloud)", "x@x", ["pi", "qwen3-coder"]],
    ["PI (glm-5.3, session 01abcdef)", "x@x", ["PI", "glm-5.3"]],
    ["Ollama/PI (glm-5.3)", "noreply@pensi.work", ["Ollama/PI", "glm-5.3"]],
    ["Gemini CLI (gemini-3-pro)", "x@x", ["Gemini CLI", "gemini-3-pro"]],
    ["tool (model) (extra)", "x@x", ["tool", "model) (extra"]],
    ["  Claude (sonnet 4.5)  ", "x@x", ["Claude Code", "sonnet 4.5"]],
  ]);
});

Deno.test("classifyCoAuthor: anthropic email / name", () => {
  check([
    ["Claude", "noreply@anthropic.com", ["Claude Code", "unknown model"]],
    ["Claude Opus 4.6 (1M context)", "x@x", ["Claude Code", "Opus 4.6"]],
    ["Claude (1M context)", "x@x", ["Claude Code", "unknown model"]],
    ["Sonnet 4.5", "someone@x.com", ["Claude Code", "Sonnet 4.5"]],
    ["fable 6.1", "x@x", ["Claude Code", "fable 6.1"]],
    ["Helper", "NOREPLY@ANTHROPIC.COM", ["Claude Code", "Helper"]],
    ["claudebot", "x@x", null], // no word boundary after "claude"
    ["opusé", "x@x", null], // Python \b is Unicode-aware
  ]);
});

Deno.test("classifyCoAuthor: gpt-* -> Codex", () => {
  check([
    ["gpt-5.1-codex-max", "x@x", ["Codex", "gpt-5.1-codex-max"]],
    ["GPT-6.1-sol", "x@x", ["Codex", "GPT-6.1-sol"]],
    ["gpt-oss:120b-cloud", "x@x", ["Codex", "gpt-oss:120b-cloud"]],
  ]);
});

Deno.test("classifyCoAuthor: bare harness names", () => {
  check([
    ["pi", "x@x", ["pi", "unknown model"]],
    ["PI-Warm", "x@x", ["pi", "unknown model"]],
    ["agent", "bot@pi.dev", ["pi", "unknown model"]],
    ["pi-swarm", "x@x", ["pi-swarm", "unknown model"]],
    ["Cursor", "cursoragent@cursor.com", ["Cursor", "unknown model"]],
    ["dsf", "dsf@noreply.pensi.work", ["DSF", "unknown model"]],
    ["dark-software-fab", "x@x", ["DSF", "unknown model"]],
    ["pensi-agent", "x@x", ["pensi-agent", "unknown model"]],
    ["unknown", "x@x", ["unknown tool", "unknown model"]],
    ["mystery bot", "agent@pensi.work", ["unknown tool", "mystery bot"]],
    ["", "agent@pensi.work", ["unknown tool", "unknown model"]],
  ]);
});

Deno.test("classifyCoAuthor: open-weight models via pi", () => {
  check([
    ["glm-5.3", "x@x", ["pi", "glm-5.3"]],
    ["deepseek-v4-pro", "x@x", ["pi", "deepseek-v4-pro"]],
    ["Qwen3 Coder", "x@x", ["pi", "Qwen3 Coder"]],
    ["phi-4", "x@x", ["pi", "phi-4"]],
    ["llama3.3:cloud", "x@x", ["pi", "llama3.3"]],
    ["Kimi K2 (1M context)", "x@x", ["pi", "Kimi K2"]],
    ["Kimi", "x@x", ["pi", "Kimi"]], // KELVIN SIGN folds to k under re.I
  ]);
});

Deno.test("classifyCoAuthor: humans and placeholders -> null", () => {
  check([
    ["Jane Doe", "jane@example.org", null],
    ["Your Name", "you@example.com", null],
    ["your name", "x@x", null],
    ["Alex", "alex@x", null],
    ["ALEX", "a@b", null],
    ["Someone", "you@example.com", null],
    ["Claude (opus 5.5)", "YOU@example.com", null],
  ]);
});

Deno.test("classifyCoAuthor: unexpanded ${...} -> pi-swarm", () => {
  check([
    ["${PI_MODEL}", "noreply@pensi.work", ["pi-swarm", "unknown model"]],
    ["pi (${PI_MODEL})", "x@x", ["pi-swarm", "unknown model"]],
  ]);
});

Deno.test("classifyCoAuthor: Python whitespace and dot semantics", () => {
  check([
    [" Cursor ", "x@x", ["Cursor", "unknown model"]],
    ["\x1fpi\x1f", "x@x", ["pi", "unknown model"]], // str.strip() drops \x1c-\x1f
    ["Codex \x1fo3", "x@x", ["Codex", "o3"]], // \s matches \x1f
    ["CLAUDE x", "x@x", ["Claude Code", "x"]], // . matches U+2028
  ]);
});

Deno.test("normModel", () => {
  assertEquals(normModel("Opus 4.6 (1M context)"), "Opus 4.6");
  assertEquals(normModel("glm-5.3, session 01abc"), "glm-5.3");
  assertEquals(normModel("qwen3:cloud"), "qwen3");
  assertEquals(normModel("Ollama/glm-5.3"), "glm-5.3");
  assertEquals(normModel("claude opus 4.1"), "opus 4.1");
  assertEquals(normModel("(1M context)"), "unknown model");
  assertEquals(normModel(""), "unknown model");
});

Deno.test("canon: harness and model normalization", () => {
  assertEquals(canon("Claude Code", "Opus 4.6"), ["Claude", "opus 4.6"]);
  assertEquals(canon("claude", "x"), ["Claude", "x"]);
  assertEquals(canon("codex", "gpt-6.1-sol"), ["Codex", "gpt-6.1 sol"]);
  assertEquals(canon("Codex", "GPT-5.1-codex-max"), [
    "Codex",
    "gpt-5.1-codex max",
  ]);
  assertEquals(canon("Codex", "gpt-5.6"), ["Codex", "gpt-5.6"]);
  assertEquals(canon("cursor", "composer-1"), ["Cursor", "composer-1"]);
  assertEquals(canon("pi", "unknown model"), ["PI", "unknown model"]);
  assertEquals(canon("pi", "glm-5.3"), ["Ollama/PI", "glm-5.3"]);
  assertEquals(canon("pi", "ophi"), ["Ollama/PI", "ophi"]);
  assertEquals(canon("pi-swarm", "unknown model"), [
    "Ollama/PI",
    "unknown model",
  ]);
  assertEquals(canon("Ollama/PI", "Qwen3"), ["Ollama/PI", "qwen3"]);
  assertEquals(canon("PI", " MODEL "), ["PI", "model"]);
  // unknown tools are returned as given (not stripped), model lowercased
  assertEquals(canon(" Gemini CLI", "Gemini-3"), [" Gemini CLI", "gemini-3"]);
});

Deno.test("family", () => {
  assertEquals(family("Claude", "opus 5.5"), "Anthropic");
  assertEquals(family("Codex", "claude-x"), "Anthropic");
  assertEquals(family("Ollama/PI", "gpt-oss:120b"), "Open-weight");
  assertEquals(family("Codex", "unknown model"), "OpenAI");
  assertEquals(family("Tool", "o3"), "OpenAI");
  assertEquals(family("Tool", "pro3"), "Unknown");
  assertEquals(family("Gemini CLI", "gemini-3-pro"), "Google");
  assertEquals(family("Ollama/PI", "glm-5.3"), "Open-weight");
  assertEquals(family("PI", "unknown model"), "Unknown");
  assertEquals(family("DSF", "unknown model"), "Unknown");
  assertEquals(family("Cursor", "composer-1"), "Unknown");
});

Deno.test("classify + canon pipeline", () => {
  const run = (n: string, e: string) => {
    const c = classifyCoAuthor(n, e);
    return c && canon(...c);
  };
  assertEquals(run("Codex gpt-6.1-sol", "x@x"), ["Codex", "gpt-6.1 sol"]);
  assertEquals(run("ollama (qwen3-coder:cloud)", "x@x"), [
    "Ollama/PI",
    "qwen3-coder",
  ]);
  assertEquals(run("pi", "x@x"), ["PI", "unknown model"]);
  assertEquals(run("${X}", "x@x"), ["Ollama/PI", "unknown model"]);
});

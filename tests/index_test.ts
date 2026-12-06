import { assertEquals } from "jsr:@std/assert@^1";
import { buildSessionIndex, loadSessionIndex } from "../src/index.ts";

Deno.test("buildSessionIndex indexes sha and unique long subjects", () => {
  const root = Deno.makeTempDirSync();
  const logs = `${root}/logs`;
  Deno.mkdirSync(logs);
  const file = `${logs}/session.jsonl`;
  Deno.writeTextFileSync(
    file,
    [
      '{"model":"glm-5.3"}',
      "[main 1234567] Some subject line that is long enough here",
      "[main abcdef0] A second distinct subject that is long enough",
      "[main 7654321] Some subject line that is long enough here",
    ].join("\n"),
  );
  Deno.writeTextFileSync(
    `${logs}/other.jsonl`,
    [
      '{"model":"qwen-2.5"}',
      "[main 7654321] Some subject line that is long enough here",
    ].join("\n"),
  );
  const out = `${root}/index.json`;
  buildSessionIndex(out, { PI: logs });
  const index = loadSessionIndex(out);
  assertEquals(index.lookup("1234567fffffff", "unmatched subject"), [
    "Ollama/PI",
    "glm-5.3",
  ]);
  assertEquals(
    index.lookup("no-match", "A second distinct subject that is long enough"),
    ["Ollama/PI", "glm-5.3"],
  );
  assertEquals(index.lookup("no-match", "short"), null);
  const raw = JSON.parse(Deno.readTextFileSync(out));
  assertEquals(
    "Some subject line that is long enough here" in raw.subject,
    false,
  );
});

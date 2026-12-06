import type { Attribution } from "./types.ts";
import { canon } from "./classify.ts";

export interface SessionIndex {
  lookup(sha: string, subject: string): Attribution | null;
}
export const INDEX_PATH = `${
  Deno.env.get("HOME") ?? ""
}/.local/share/ai-stats/session-index.json`;
export const COMMIT_OUT = String
  .raw`\[[^\]\s"\\]+ ([0-9a-f]{7,12})\] ([^"\\\n]{3,200})`;
export const LOG_DIRS = {
  Claude: "~/.claude/projects",
  Codex: "~/.codex/sessions",
  PI: "~/.pi/agent/sessions",
} as const;

function expand(path: string): string {
  return path === "~"
    ? Deno.env.get("HOME") ?? path
    : path.startsWith("~/")
    ? `${Deno.env.get("HOME") ?? ""}/${path.slice(2)}`
    : path;
}

function commandText(command: string, args: string[]): string {
  try {
    const result = new Deno.Command(command, {
      args,
      stdout: "piped",
      stderr: "null",
    }).outputSync();
    return new TextDecoder().decode(result.stdout);
  } catch {
    return "";
  }
}

function logModel(
  harness: keyof typeof LOG_DIRS,
  path: string,
): [string, string] {
  const out = commandText("rg", [
    "-o",
    "-m2",
    String.raw`"(model|modelId|provider)":"[^"]+"`,
    path,
  ]);
  const kv: Record<string, string> = {};
  for (const m of out.matchAll(/"(model|modelId|provider)":"([^"]+)"/g)) {
    kv[m[1]] = m[2];
  }
  let model = kv.modelId || kv.model || "unknown model";
  if (harness === "Claude") {
    const m = model.match(/^claude-(opus|sonnet|haiku|fable)-(\d+)-(\d+)/);
    model = m ? `${m[1]} ${m[2]}.${m[3]}` : model;
    return ["Claude", model];
  }
  if (harness === "PI") {
    return [
      kv.provider === "ollama" || model.endsWith(":cloud") ? "Ollama/PI" : "PI",
      model,
    ];
  }
  return [harness, model];
}

interface RawIndex {
  sha: Record<string, [string, string]>;
  subject: Record<string, [string, string]>;
}

/** Build the session index; dirs can override the default home-directory log locations for fixtures. */
export function buildSessionIndex(
  path: string = INDEX_PATH,
  dirs: Record<string, string> = LOG_DIRS,
): void {
  const bySha: Record<string, [string, string]> = {};
  const bySubject: Record<string, [string, string] | "ambiguous"> = {};
  for (const [harnessName, rawDir] of Object.entries(dirs)) {
    if (!(harnessName in LOG_DIRS)) continue;
    const harness = harnessName as keyof typeof LOG_DIRS;
    const dir = expand(rawDir);
    try {
      if (!Deno.statSync(dir).isDirectory) continue;
    } catch {
      continue;
    }
    const out = commandText("rg", [
      "-o",
      "-N",
      "--with-filename",
      "-e",
      COMMIT_OUT,
      dir,
    ]);
    const models = new Map<string, [string, string]>();
    for (const line of out.split(/\r?\n/)) {
      const sep = line.indexOf(":[");
      if (sep < 0) continue;
      const file = line.slice(0, sep), hit = line.slice(sep + 1);
      const m = hit.match(/^[^\]\s]+ ([0-9a-f]{7,12})\] (.+)/);
      if (!m) continue;
      let attribution = models.get(file);
      if (!attribution) {
        attribution = canon(...logModel(harness, file));
        models.set(file, attribution);
      }
      bySha[m[1]] = attribution;
      const subject = m[2].trim();
      const prev = bySubject[subject];
      bySubject[subject] = prev === undefined ||
          (Array.isArray(prev) && prev[0] === attribution[0] &&
            prev[1] === attribution[1])
        ? attribution
        : "ambiguous";
    }
  }
  const subjects: Record<string, [string, string]> = {};
  for (const [subject, value] of Object.entries(bySubject)) {
    if (value !== "ambiguous" && subject.length >= 20) {
      subjects[subject] = value;
    }
  }
  const raw: RawIndex = { sha: bySha, subject: subjects };
  const parent = path.slice(0, path.lastIndexOf("/"));
  if (parent) Deno.mkdirSync(parent, { recursive: true });
  Deno.writeTextFileSync(path, JSON.stringify(raw));
  console.log(
    `indexed ${Object.keys(bySha).length} commit SHAs and ${
      Object.keys(subjects).length
    } unique subjects from session logs -> ${path}`,
  );
}

export function loadSessionIndex(path: string): SessionIndex {
  let loaded: {
    sha: Map<string, readonly [string, Attribution]>;
    subject: Record<string, [string, string]>;
  } | null = null;
  const ensureLoaded = (): NonNullable<typeof loaded> => {
    if (loaded) return loaded;
    try {
      const raw = JSON.parse(Deno.readTextFileSync(path)) as RawIndex;
      loaded = {
        sha: new Map(
          Object.entries(raw.sha).map((
            [key, value],
          ) => [key.slice(0, 7), [key, value]]),
        ),
        subject: raw.subject,
      } as unknown as NonNullable<typeof loaded>;
    } catch {
      loaded = { sha: new Map(), subject: {} };
    }
    return loaded;
  };
  return {
    lookup(sha: string, subject: string): Attribution | null {
      const index = ensureLoaded();
      const short = index.sha.get(sha.slice(0, 7));
      if (short && sha.startsWith(short[0])) return short[1];
      return index.subject[subject.trim()] ?? null;
    },
  };
}

---
purpose: >
  Index for the ai-stats repo: what the tool is, how the code is shaped, and
  where to look before changing anything. Read this first; do not violate it.
how_to_read: >
  Front matter, then the architect summary (what the system is as shipped),
  the module diagram, Status, Open items, and Pointers. Sections 1-4 below are
  the user-facing description; section 5 is the developer map.
how_to_update: >
  Keep it an index, not a spec: never paste procedures, logs, or long tables.
  When structure or behavior changes, replace the relevant lines; do not
  append history. Commit OUTLINE.md together with the change it describes.
sections:
  - Use
  - The convention it measures
  - How a commit is classified
  - Dashboard and known gaps
  - Developer map
---

# ai-stats

How much of my code each AI harness and model helped write, across every repo under `~/projects`.
Local only: it reads git history and agent session logs on this machine and writes a text report or
a self-contained HTML dashboard. Nothing is uploaded. Shipped as a Deno 2 TypeScript CLI (no
Python).

## 1. Use

```sh
ai-dashboard              # rebuild the log index, rescan ~/projects, write + open the dashboard
ai-dashboard ~/some/dir   # scan a different folder
git ai-stats              # text report for the current repo
git ai-stats --scan ~/projects --per-repo   # per-repo breakdown
git ai-stats --json       # machine-readable
git ai-stats --build-index                  # refresh the session-log index only
git ai-stats --help       # usage; usage errors exit 2
```

`git ai-stats` isn't a built-in git command: git runs any `git-<name>` program on PATH.
`git-ai-stats` is the sh shim at this repo's root; `ai-stats`, `git-ai-stats` and `ai-dashboard` in
`~/.local/bin` are symlinks to the repo files (`git-ai-stats` and `ai-dashboard`).

Output: `~/.local/share/ai-stats/ai-contribution.html` (dashboard) and
`~/.local/share/ai-stats/session-index.json` (log index).

## 2. The convention it measures

Every commit ends with exactly one AI co-author line, when an agent helped:

```
Co-Authored-By: <harness> (<model>) <vendor address>
e.g. Claude (opus 5.5) <noreply@anthropic.com> · Codex (gpt-6.2 astra) <noreply@openai.com>
     Ollama/PI (glm-5.3) <noreply@pensi.work> · Ollama/DSF (glm-5.3) <noreply@pensi.work>
```

The address is the vendor's, so GitHub credits the vendor's account. The author is me; the
author-email regexes live in `~/.config/ai-stats/authors.txt` (override with `AI_STATS_AUTHORS`),
deliberately outside this repo.

## 3. How a commit is classified

1. **Declared:** parse `Co-Authored-By:` lines (also old ones written with a literal `\n`),
   normalize ~40 historical labels into `<harness> (<model>)`.
2. **Inferred:** missing or "unknown" labels are looked up in the session-log index (git's
   `[branch sha] subject` output in Claude Code, Codex and pi logs; refresh with `--build-index`).
3. **Bot authors** (DSF resolver identities) count as `DSF (unknown model)`.
4. Otherwise **No AI**.

Only commits whose author email matches are counted; the same commit in two clones counts once (by
SHA). Lockfiles, binaries and any file changing more than 5,000 lines in one commit are ignored for
line counts.

## 4. Dashboard and known gaps

KPIs, commits per month by model family, a month-by-month table, family share by commits vs lines,
by harness, top models, by repo.

Gaps: DSF/FCP resolver work in `.work/` worktrees isn't scanned; cloud agents need the rule in their
own settings; code pasted from a chat window looks like No AI; "AI-assisted" means an agent was
involved, not that it wrote every line.

## 5. Developer map

```mermaid
flowchart LR
  subgraph cli
    main.ts["src/main.ts<br/>parseArgs, help, exit codes"]
  end
  subgraph core["pure logic"]
    classify.ts["classify.ts<br/>trailer -> harness/model/family"]
    summarize.ts["summarize.ts<br/>counters, months, pct"]
    report.ts["report.ts (text)"]
    render.ts["render.ts (HTML)"]
  end
  subgraph io["I/O"]
    git.ts["git.ts<br/>findRepos, repoCommits, repoLines"]
    index.ts["index.ts<br/>session-log index (rg)"]
  end
  main.ts --> git.ts --> classify.ts
  git.ts --> index.ts --> classify.ts
  git.ts --> summarize.ts --> report.ts
  summarize.ts --> render.ts
  main.ts --> render.ts
```

- `src/` Deno TS modules; `src/main.ts` is the CLI entry, the only impure seam.
- `tests/` flat `*_test.ts` (`@std/assert`); `deno task gate` = fmt + lint + check + test.
  `deno task run` mirrors the shim's permission set.
- `git-ai-stats` sh shim -> `deno run src/main.ts`; `ai-dashboard` sh wrapper.
- The 2026-12 port from Python to Deno TS was accepted on byte-parity with the Python tool (JSON,
  text, HTML and the built index all diffed clean); keep output format changes deliberate from here
  on.
- Classification of a co-author line depends only on `classify.ts`; the normalization rules above
  (section 2) are the product behavior it encodes.

## Status

- Python script removed; the tool is 100% Deno TS, parity-verified 2026-12-06.
- All three entry points (`ai-stats`, `git ai-stats`, `ai-dashboard`) live.

## Open items

- Index validation: `session-index.json` has no schema version; a stale or corrupt index silently
  changes inferred attributions (rebuild to fix).
- Possible follow-ups from the port review: `deno compile` binary instead of the sh shim;
  `--no-color` handling if the CLI ever emits ANSI.

## Pointers

- next.md (while a refactor run is active): phase plan and verify criteria.
- `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`: the co-author convention
  this tool measures.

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
a self-contained HTML dashboard. Nothing is uploaded. Shipped as a Deno 2 TypeScript CLI
(`gitstats`), no Python, one entry point.

## 1. Use

```sh
gitstats ai                          # text report for the current repo
gitstats ai --scan ~/projects --per-repo   # per-repo breakdown
gitstats ai --json --since 2026-01-01      # machine-readable, date-scoped
gitstats ai --html FILE              # write a self-contained dashboard to FILE
gitstats ai dashboard [DIR]          # rebuild index, scan (default ~/projects), write + open the dashboard
gitstats ai index                    # rebuild the session-log index only
gitstats --help / gitstats ai --help # usage; usage errors exit 2
```

`gitstats` is installed via `deno install -g` (~/.local/bin/gitstats), pointing at this repo's
src/main.ts with scoped permissions. There is exactly one entry point; the historical names
(git-ai-stats, ai-stats, ai-dashboard, `git
ai-stats`) were removed in 3.0.0.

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
   `[branch sha] subject` output in Claude Code, Codex and pi logs; refresh with
   `gitstats ai index`).
3. **Bot authors** (DSF resolver identities) count as `DSF (unknown model)`.
4. Otherwise **Unattributed**: no co-author line and no surviving log evidence. Two causes,
   indistinguishable in git: your own hand edits, and agent commits whose logs expired (Claude Code
   keeps ~30 days) or whose harness never wrote the line.

Only commits whose author email matches are counted; the same commit in two clones counts once (by
SHA). Lockfiles, binaries and any file changing more than 5,000 lines in one commit are ignored for
line counts.

## 4. Dashboard and known gaps

KPIs; commits per month by model family; **harness usage per month** (stacked columns by harness
with a counts/share toggle, hover-isolate legend, keyboard tooltips, and a compact harness x month
heatmap); a month-by-month table; family share by commits vs lines; by harness; top models; by repo.

Gaps: DSF/FCP resolver work in `.work/` worktrees isn't scanned; cloud agents need the rule in their
own settings; code pasted from a chat window counts as Unattributed; "AI-assisted" means an agent
was involved, not that it wrote every line.

## 5. Developer map

```mermaid
flowchart LR
  subgraph cli
    main.ts["src/main.ts<br/>subcommands: ai / ai dashboard / ai index<br/>help as data, exit codes"]
  end
  subgraph core["pure logic"]
    classify.ts["classify.ts<br/>trailer -> harness/model/family"]
    summarize.ts["summarize.ts<br/>counters, months, pct"]
    report.ts["report.ts (text)"]
    render.ts["render.ts (HTML + widgets)"]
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
  `deno task run` mirrors the installed entry's permissions.
- Dashboard is one self-contained HTML file: inline CSS/JS, no CDN, dark-mode aware,
  keyboard-accessible tooltips (popover), zero-JS-required fallbacks.
- The 2026-12 port from Python was accepted on byte-parity; the 3.0.0 surface change (gitstats
  subcommands, Unattributed rename) is deliberate.
- Classification of a co-author line depends only on `classify.ts`; the normalization rules above
  (section 2) are the product behavior it encodes.

## Status

- v3.0.0: single `gitstats` entry point; old names (git-ai-stats, ai-stats, ai-dashboard) removed.
  100% Deno TS, gate green, live dashboard verified.
- Dashboard carries the harness-per-month card, share toggle and heatmap.

## Open items

- Index validation: `session-index.json` has no schema version; a stale or corrupt index silently
  changes inferred attributions (rebuild to fix).
- Possible follow-ups: `deno compile` binary instead of the deno-install entry; `--no-color`
  handling if the CLI ever emits ANSI.

## Pointers

- `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`: the co-author convention
  this tool measures.

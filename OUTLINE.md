---
purpose: >
  Index for the gitstats repo: what the tool is, how the code is shaped, and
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

# gitstats

How much of your code each AI harness and model helped write, across GitHub repositories or local
checkouts. By default, it reads GitHub history over the network and local agent session logs, then
writes a self-contained HTML dashboard. Nothing is uploaded. Shipped as a Deno 2 TypeScript CLI
(`gitstats`), no Python, one entry point.

## 1. Use

```sh
gitstats                 # sync GitHub and write + open the dashboard
gitstats --local [DIR]   # scan local repos (default ~/projects), write + open the dashboard
gitstats --help      # usage; usage errors go to stderr, exit 2
gitstats --version
```

Installed via `deno install -g` (see README.md) with scoped permissions. v0.5.0 (breaking) makes
GitHub sync the default; `--local [DIR]` keeps the focused local scan. v0.4.0 removed the text
report, JSON output (`--json`, `--per-repo`, `--since`, `--author`, `--html`, `--scan`), the `ai`
subcommands and the older command names.

Output: `$TMPDIR/gitstats/ai-contribution.html` (dashboard), `$TMPDIR/gitstats/session-index.json`
(log index), and `$TMPDIR/gitstats/github-sync.json` (remote cache). All are ephemeral. Remote mode
reads repositories you can access and commits on default branches. Local mode scans all branches
under the selected directory. Remote line totals include lockfiles and generated files that local
mode filters out.

## 2. The convention it measures

Every commit ends with exactly one AI co-author line, when an agent helped:

```
Co-Authored-By: <harness> (<model>) <vendor address>
e.g. Claude (opus 5.5) <noreply@anthropic.com> · Codex (gpt-6.2 astra) <noreply@openai.com>
     Ollama/PI (glm-5.3) <noreply@pensi.work> · Ollama/DSF (glm-5.3) <noreply@pensi.work>
```

The address is the vendor's, so GitHub credits the vendor's account. The commit author is you; the
author-email regexes live in `~/.config/gitstats/authors.txt` (override with `GITSTATS_AUTHORS`),
deliberately outside this repo.

## 3. How a commit is classified

1. **Declared:** parse `Co-Authored-By:` lines (also old ones written with a literal `\n`),
   normalize ~40 historical labels into `<harness> (<model>)`.
2. **Inferred:** missing or "unknown" labels are looked up in the session-log index (git's
   `[branch sha] subject` output in Claude Code, Codex and pi logs; rebuilt on every run).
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
Hover the header: a small copy button appears and puts a summary image on the clipboard (offscreen
canvas, download fallback, self-clearing status bubble; invisible, and out of the tab order, until
the page's script runs). Every widget card (five charts plus the Month by month and By repo tables)
carries the same button pinned to the right end of its heading row: it traces the card's live
contents, frames the crop with a fresh title and a slim gitstats footer showing the months covered,
and copies that as an image. The monthly charts span one year, the same window the Month by month
table shows. The table exports skip the reading note under Month by month.

Gaps: DSF/FCP resolver work in `.work/` worktrees isn't scanned; cloud agents need the rule in their
own settings; code pasted from a chat window counts as Unattributed; "AI-assisted" means an agent
was involved, not that it wrote every line; the image-copy buttons are hover-only (header and chart
cards), so touch devices don't get them.

## 5. Developer map

```mermaid
flowchart LR
  subgraph cli
    main.ts["src/main.ts<br/>single command gitstats / --local [DIR]<br/>help as data, exit codes"]
  end
  subgraph core["pure logic"]
    classify.ts["classify.ts<br/>trailer -> harness/model/family"]
    summarize.ts["summarize.ts<br/>counters, months, pct"]
    render.ts["render.ts (HTML + widgets)"]
  end
  subgraph io["I/O"]
    git.ts["git.ts<br/>findRepos, repoCommits, repoLines"]
    github.ts["github.ts<br/>GraphQL client and auth"]
    sync.ts["sync.ts<br/>incremental cache"]
    index.ts["index.ts<br/>session-log index (rg)"]
  end
  main.ts --> git.ts --> classify.ts
  main.ts --> github.ts --> sync.ts --> classify.ts
  sync.ts --> summarize.ts
  git.ts --> index.ts --> classify.ts
  git.ts --> summarize.ts --> render.ts
  main.ts --> render.ts
```

- `src/` Deno TS modules; `src/main.ts` is the CLI entry, the only impure seam.
- `tests/` flat `*_test.ts` (`@std/assert`); `deno task check` is the single verification entry;
  `deno task gate` = check + tests. `deno task run` mirrors the installed entry's permissions. No
  CI: verification is the local gate (deliberate; the repo ships no workflow files).
- Code standard (README, Contributing): follow deno.json fmt/lint; explicit parameter and return
  types, no `any`; `deno fmt`, `deno lint` (zero warnings), `deno check src/ tests/` (zero errors)
  before finishing; no `// deno-lint-ignore`; dashboard stays inline-only, no CDN.
- Dashboard is one self-contained HTML file: inline CSS/JS, no CDN, dark-mode aware,
  keyboard-accessible tooltips (popover), zero-JS-required fallbacks.
- The 2026-12 port from Python was accepted on byte-parity. v0.5.0 flips the default to remote sync;
  use `--local [DIR]` for the local view. Remote charts omit non-default-branch commits and include
  lockfiles and generated files in aggregate line totals.
- Classification of a co-author line depends only on `classify.ts`; the normalization rules above
  (section 2) are the product behavior it encodes.

## Status

- v0.4.0 tagged. The v0.5.0 GitHub-default CLI is under development. MIT licensed; the repository
  visibility flip is still pending on github.com/oocoder/gitstats.
- 100% Deno TS. Dashboard carries the harness-per-month card, share toggle and heatmap.

## Open items

- Host-log style automation no longer counts as Unattributed: those scripts now commit as a
  dedicated bot author (`ops-bot@pensi.work`) outside the authors file, so the commits are simply
  not the operator's. A repo with unattended automation that still commits as the human should do
  the same (a separate bot author identity, per the github-actions[bot] convention; a co-author
  trailer is for human+AI pairs).
- Index schema versioning: `session-index.json` has no schema version; a stale or corrupt index
  silently changes inferred attributions (rebuild to fix).
- Possible follow-up: a `deno compile` binary instead of the deno-install entry.
- Date formats differ across views (tooltips `2026-05`, table `May 2026`, axis `26/05`); unifying
  them is a code change beyond copy.
- Chart window toggles (3m/6m/1yr): the charts now cap at one year, matching the Month by month
  table. Shorter spans would need a toggle control and re-anchoring the minimum-width padding.
- Design-review batch 2 (palette/CVD, light-theme heatmap low tiers) and batch 3 (a11y: tab stops,
  aria names, tooltip scroll/Escape) remain open from the review round; the header copy button is
  the page's first tab stop now.

## Pointers

- `README.md`: public install, usage, configuration, privacy, contributing.
- `LICENSE`: MIT.
- `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`: the co-author convention
  this tool measures.

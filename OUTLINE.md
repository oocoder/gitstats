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
checkouts. By default, it reads GitHub history over the network, then writes a self-contained HTML
dashboard. Nothing is uploaded. Shipped as a Deno 2 TypeScript CLI (`gitstats`), no Python, one
entry point.

## 1. Use

```sh
gitstats                     # sync GitHub and write the dashboard
gitstats --local [DIR|=DIR]  # scan local repos (default ~/projects) and write the dashboard
gitstats --help               # also -h, anywhere on the line; --version is also -V and -v
```

Streams and codes: progress, warnings and errors go to stderr; stdout carries one line,
`wrote
<path>`. The browser opens only when stdout is a terminal. Exit 0: the page was written
(repos that could not be read are reported on stderr, with their count and names). Exit 1: nothing
was written (no repos under the directory, nothing readable at all, or an unexpected failure). Exit
2: the command line or the authors file could not be used. Every failure is one plain line; a stack
trace never reaches the user (`src/errors.ts`).

Installed via `deno install -g` (see README.md) with scoped permissions. v0.6.0 (breaking) follows
the Command Line Interface Guidelines: incomplete syncs are reported, the author question is
explicit, progress moves to stderr, exit codes are 0, 1 and 2. v0.5.0 (breaking) makes GitHub sync
the default; `--local [DIR]` keeps the focused local scan. v0.4.0 removed the text report, JSON
output (`--json`, `--per-repo`, `--since`, `--author`, `--html`, `--scan`), the `ai` subcommands and
the older command names.

Output: `$TMPDIR/gitstats/ai-contribution.html` (dashboard) and `$TMPDIR/gitstats/github-sync.json`
(remote cache). Both are ephemeral. Remote mode reads repositories you can access and commits on
default branches. Local mode scans all branches under the selected directory. Remote line totals
include lockfiles and generated files that local mode filters out.

## 2. The convention it measures

Every commit ends with exactly one AI co-author line, when an agent helped:

```
Co-Authored-By: <harness> (<model>) <vendor address>
e.g. Claude (opus 5.5) <noreply@anthropic.com> · Codex (gpt-6.2 astra) <noreply@openai.com>
     Ollama/PI (glm-5.3) <noreply@pensi.work> · Ollama/DSF (glm-5.3) <noreply@pensi.work>
```

The address is the vendor's, so GitHub credits the vendor's account. The commit author is you; the
author-email regexes live in `~/.config/gitstats/authors.txt` (override with `GITSTATS_AUTHORS`),
deliberately outside this repo. There is no built-in default: without the file, the address in
`git config --global user.email` counts alone and the run says so on stderr; with neither the file
nor an address, or with an unreadable `GITSTATS_AUTHORS` path, nothing runs (exit 2).

## 3. How a commit is classified

1. **Trailer only:** parse `Co-Authored-By:` lines (also old ones written with a literal `\n`),
   normalize ~40 historical labels into `<harness> (<model>)`. Attribution depends on nothing else.
2. **Bot authors** (DSF resolver identities) count as `DSF (unknown model)`: a deterministic rule on
   the author email, not inference.
3. Otherwise **Unattributed**: no co-author line. A trailer naming an unrecognized harness or model
   counts as Unknown instead.

Attribution is deterministic: the same repos and the same authors file give the same numbers every
run. Missing or weak labels stay as they are (Unattributed or the label itself); nothing is mined
from agent session logs and nothing is guessed.

Only commits whose author email matches are counted; the same commit in two clones counts once (by
SHA). Lockfiles, binaries and any file changing more than 5,000 lines in one commit are ignored for
line counts.

## 4. Dashboard and known gaps

Top to bottom: a **lead card** with the AI-assisted share of commits over the latest 12 months, its
change against the 12 months before, and the all-time share; a **strip** of three all-time tiles
(commits and repos, AI share of lines changed, top harness); **Commits per month**, one card with a
CSS-only switch between stacked columns by harness and by model family, windowed legends, month
totals above the columns, and a compact harness x month heatmap on the same month grid; ranked cards
(by harness, top models) whose bars scale to the leader and fold entries beyond five into a grey
Other row, Unattributed kept as its own neutral row; a Month by month table covering exactly the
chart window; By repo. Zero commits anywhere reads a dash. The page opens on the 12-month window;
the lead figure comes from the windowed month detail, never the all-time rate. Hover the header: a
small copy button appears and puts a summary image on the clipboard (offscreen canvas, download
fallback, self-clearing status bubble; invisible, and out of the tab order, until the page's script
runs). Every widget card carries the same button pinned to the right end of its heading row: it
traces the card's live contents, frames the crop with a fresh title and a slim gitstats footer
showing the months covered, and copies that as an image. One closed Definitions block holds the
three notes. The layout is a 12-column grid: side by side cards from 760 px, a capped content width
on ultrawide screens, one column at phone width.

Gaps: DSF resolver work in `.work/` worktrees isn't scanned; cloud agents need the rule in their own
settings; code pasted from a chat window counts as Unattributed; "AI-assisted" means an agent was
involved, not that it wrote every line; the image-copy buttons appear on keyboard focus as well as
on hover; every chart value is in a visually hidden table linked from its chart, since hover
tooltips do not exist on touch screens and close on Escape and on scroll; per-segment values are not
yet shown to a sighted keyboard user, who reaches the month table instead; the palette module
`src/palette.ts`, checked by `tests/palette_test.ts`, is wired in. `/tmp/gs-critique/measure.ts`
(outside the repo) measures the rendered page in headless Chrome at three widths in both themes.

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
  end
  main.ts --> git.ts --> classify.ts
  main.ts --> github.ts --> sync.ts --> classify.ts
  sync.ts --> summarize.ts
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

- v0.6.0: Command Line Interface Guidelines, answer-first dashboard. GitHub sync is the default,
  `--local [DIR]` the focused scan, attribution is trailer-only and deterministic. MIT licensed;
  public at github.com/oocoder/gitstats.
- 100% Deno TS. Dashboard carries the harness-per-month card, share toggle and heatmap.
- The dashboard design review round is shipped in full: every card states its window, months read
  left to right, no data reads a dash, the page leads with the 12-month AI share and its change
  against the year before, one monthly card switches between harness and model family, the palette
  is checked for colour-blind vision and wired in, and the page has few tab stops with a data table
  behind every chart. The design is in the Pointers below.

## Open items

- Host-log style automation no longer counts as Unattributed: those scripts now commit as a
  dedicated bot author (`ops-bot@pensi.work`) outside the authors file, so the commits are simply
  not the operator's. A repo with unattended automation that still commits as the human should do
  the same (a separate bot author identity, per the github-actions[bot] convention; a co-author
  trailer is for human+AI pairs).
- Possible follow-up: a `deno compile` binary instead of the deno-install entry.
- Date formats differ across views (tooltips `2026-05`, table `May 2026`, axis `26/05`); unifying
  them is a code change beyond copy.
- Chart window toggles (3m/6m/1yr): the charts now cap at one year, matching the Month by month
  table. Shorter spans would need a toggle control and re-anchoring the minimum-width padding.
- Follow-ups from the dashboard redesign, none in the approved design: per-segment values for a
  sighted keyboard user (today only the month table and the screen-reader tables carry them); a
  visible sign that the chart and tables scroll sideways inside their card on a phone; a visible cue
  for GitHub mode (today only the Definitions text says it); the Top models fold is by model rank,
  not by harness. The CLI now follows the Command Line Interface Guidelines, which changed exit
  codes and removed the match-everyone fallback (hence v0.6.0).

## Pointers

- `README.md`: public install, usage, configuration, privacy, contributing.
- `docs/plans/2026-12-25-dashboard-design-review-design.md`: the approved dashboard redesign (why,
  goals, approaches, decisions, build plan). round lands.
- `docs/plans/2026-12-07-remote-default-design.md`: the GitHub-sync default and its probe notes.
- `LICENSE`: MIT.
- `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.pi/agent/AGENTS.md`: the co-author convention
  this tool measures.

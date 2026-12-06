# next.md — Port ai-stats to a Deno TypeScript standard CLI

Goal: replace the Python `git-ai-stats` (393 lines) and keep `ai-dashboard` as a
thin wrapper, producing a clean, idiomatic Deno TypeScript CLI with the same
behavior. No Python remains. Verification is parity against Python baselines
captured in /tmp (self repo + acapi repo, JSON + text).

## Binding architecture decisions

- Same CLI surface as today (it is already reasonable): `[paths...]`,
  `--scan DIR`, `--json`, `--per-repo`, `--since DATE`, `--author REGEX`,
  `--html FILE`, `--build-index`. Added: `-h/--help`, `-V/--version`.
  Usage errors print to stderr and exit 2. Flags via `@std/cli` `parseArgs`
  (jsr import), manual subcommand scaffolding not needed (no subcommands).
- Entry points keep working without touching `~/.local/bin`:
  `git-ai-stats` becomes a tiny POSIX sh shim that execs
  `deno run --allow-... src/main.ts "$@"` (the existing symlinks
  `ai-stats`, `git-ai-stats` point at this file, so git's `git ai-stats`
  keeps working). `ai-dashboard` stays a sh wrapper calling the CLI.
- Module shape (port of the Python monolith, split by I/O boundary):
  - `src/types.ts` — shared types only (Commit, Summary, Config).
  - `src/classify.ts` — pure: normModel, classify, canon, family. No I/O.
  - `src/index.ts` — session-log index: buildIndex (rg over log dirs),
    indexLookup. Reads/writes `~/.local/share/ai-stats/session-index.json`.
  - `src/git.ts` — git I/O: findRepos, repoCommits, repoLines.
  - `src/summarize.ts` — pure: summarize (Counters, month detail).
  - `src/report.ts` — pure: text report (pct, show).
  - `src/render.ts` — pure: HTML dashboard render.
  - `src/main.ts` — CLI entry: parseArgs, help text, dispatch, exit codes.
- Tests in `tests/` (`*_test.ts`, `@std/assert`), pure units for
  classify/summarize/report/render plus one fixture-git-repo integration
  test for git.ts. deno.json tasks: `fmt`, `lint`, `check`, `test`,
  `gate` (fmt --check + lint + check + test), each with explicit
  permission flags, acapi style.
- Port order inside files follows the Python source; behavior is
  preserved bit-for-bit where feasible (regexes copied verbatim).

## Phases

1. **investigate** — read-only research: acapi house CLI style + Deno CLI
   best practices (gask). Fold findings into this plan.
   Done when: both research reports are in and the CLI/exit-code/task
   conventions above are confirmed or amended.

   Outcome (both reports in): confirmed. parseArgs from `@std/cli/parse-args`
   (skill + gask) over acapi's manual parser — flat flag surface, no
   subcommands. Adopted from acapi: pure functions with injected io where
   practical; usage errors -> stderr, exit 2, `CLI_USAGE`-style code-first
   messages; help as data; fmt lineWidth 100 / 2-space indent; explicit
   lint rules (`explicit-function-return-type`,
   `explicit-module-boundary-types`); flat `tests/*_test.ts` with
   `@std/assert`; tasks never use `-A`.

2. **port modules** — three writers, disjoint file sets, one worktree each
   (`.work/refa-*`, branch `refa/port-<set>`), each commits only its files:
   - A: `src/types.ts`, `src/classify.ts`, `src/index.ts`, `tests/classify_test.ts`
   - B: `src/git.ts`, `src/summarize.ts`, `tests/git_test.ts`, `tests/summarize_test.ts`
   - C: `src/report.ts`, `src/render.ts`, `tests/report_test.ts`, `tests/render_test.ts`
   Each writer gets the full Python source path and the type contract.
   Done when: all three branches merged into main and `deno check` passes
   on the merged tree.

3. **integrate cli** — one writer (or root): `src/main.ts`, `deno.json`,
   `git-ai-stats` sh shim, `ai-dashboard` wrapper update, delete Python
   script and `__pycache__`, update `.gitignore`. `deno task gate` green.
   Done when: `deno task gate` passes on main and `git ai-stats --help`
   prints usage.

4. **verify & land** — parity checks against /tmp baselines (JSON diff of
   self + acapi; text report diff), one live dashboard build, OUTLINE.md
   update, commit/merge/push, worktree cleanup, delete next.md.
   Done when: parity matches (or differences explained and accepted),
   main pushed and up to date, worktrees/branches removed.

## Verification criteria

- `deno fmt --check`, `deno lint`, `deno check src/ tests/` all clean.
- `deno test -A` green.
- `git-ai-stats --json .` output equals /tmp/ai-stats-baseline-self.json.
- `git-ai-stats --json --per-repo ~/projects/acapi` equals
  /tmp/ai-stats-baseline-acapi.json.
- Text report equals /tmp/ai-stats-baseline-self.txt (modulo formatting
  already captured).
- JSON parity notes (muse review, verified locally in verify phase):
  Python `json.dumps(indent=2)` sets `ensure_ascii=True` — escape
  non-ASCII as `\uXXXX` in the JSON output to match; `print()` adds a
  trailing newline. Also re-check any `\d`/`\w` regexes: Python's are
  Unicode by default, JS's are ASCII-only (the ported regexes use
  explicit `[0-9a-f]` classes, so this should be moot — diff decides).
- No Python files, no `__pycache__`, OUTLINE.md reflects the new layout.

# next.md: dashboard design review

## Status (checkpoint 2026-12-25)

- Design approved by the owner; committed on `main`. Phase 1 (`honest`) is active and NOT started:
  three workers (Codex, pi on GLM, pi on DeepSeek) each stopped after reading, with no edits.
  `.work/honest` on branch `feat/answer-first-honest` is clean at `main` and waits for a builder. If
  delegation fails again, the orchestrator builds phase 1 directly.
- Nothing of the dashboard has changed. `main` passes `deno task gate`.
- Phases 2 to 4 are held until phase 1 is merged and pushed.
- WisBot (an outside coding agent reached through pi's `agents` MCP server) is connected on the free
  daily allowance. It is not yet used: importing the repo needs the owner to connect GitHub to
  WisBot first. Planned role, in order: design review without edits, then one phase as a branch that
  returns as a pull request on WisBot's private copy of the repo, then screenshot checks in phase 4.
  Every change it makes passes the gate locally before it is merged.

## Swarm (pi-letsgo) state

Plan as declared in the swarm, with its state at the checkpoint:

| Phase         | State                                  | Done when                                                              |
| ------------- | -------------------------------------- | ---------------------------------------------------------------------- |
| honest        | active, no builder has edited anything | Phase 1 merged and pushed, gate green                                  |
| answer-first  | held                                   | Phase 2 merged and pushed, gate green with the known-totals test       |
| colour-access | held                                   | Phase 3 merged and pushed, palette test green                          |
| qa-docs       | held                                   | Screenshot review clean, README and OUTLINE updated, this file removed |

Tasks so far (reports live in the session's temp folder, which the OS purges):

| Task                         | Worker               | Phase  | Result                                                 |
| ---------------------------- | -------------------- | ------ | ------------------------------------------------------ |
| 1-critique-current-dashboard | claude               | none   | Source review of the current page; informed the design |
| 2-visual-critique            | claude               | none   | Screenshot review; confirmed the source findings       |
| 3-builder-check              | pi (glm-5.3-flash)   | none   | Six questions, answered in the design doc              |
| 4-wisbot-api-research        | gask                 | honest | Found WisBot's MCP route, verified in WisBot's docs    |
| 5-muse-design-opinion        | muse                 | honest | Headline window swapped into the design                |
| 6-phase-1-honest             | codex (gpt-6-luna)   | honest | Read the files, no edits                               |
| 7-phase-1-honest-pi          | pi (glm-5.3-flash)   | honest | Failed: provider error, no answer                      |
| 8-phase-1-honest-3           | pi (deepseek-v4-pro) | honest | Read the files, no edits                               |

Reported spend: $1.01, all on the two claude reviews. A new session must declare the plan again with
`swarm_plan` before dispatching phase tasks.

## Resume here

1. Build phase 1 below (worktree `.work/honest`, branch `feat/answer-first-honest`).
2. Gate green, update OUTLINE.md section 4, commit the touched files, merge to `main`, push.
3. Mark the phase done in the swarm plan and continue with phase 2.

## 1. honest

Files: `src/render.ts`, `tests/render_test.ts`.

- Lines tile prints AI lines of all lines.
- Every card heading states its window on screen; lead card and strip say all time.
- Months run oldest to newest in both column charts and the heatmap.
- Harness legend shows window counts; heatmap gets a month header and tiers scaled to the window
  maximum.
- Top harness tile and the month table's top-harnesses column never count Unattributed.
- No data reads a dash, never "0%" or "n/a".
- The generation month is marked partial; the GitHub-mode footnote moves into the lines definition.

Done when: `deno task gate` is green and its tests assert each line above on a fixed fixture.

## 2. answer-first

Files: `src/render.ts`, `tests/render_test.ts`.

- Lead card (the window's share at 44 px, its change against the twelve months before, the all-time
  share as a muted line, tooltip) and the three-tile hairline strip.
- One "Commits per month" card: radio switch By harness (default) / By model family, share toggle,
  month totals above columns, two windowed legends, hidden data tables.
- Compact heatmap on the chart's column grid: 18 px cells, month header, four tiers.
- By harness and Top models: bars scaled to the card maximum, share as text, Other fold, swatches on
  model rows.
- Family share legend becomes a family / commits % / lines % table.
- Month by month uses the chart window, tie rule, header tooltips; By repo truncates names.
- One closed Definitions block; subtitle shortened; empty state; phone and wide layout.

Done when: `deno task gate` is green, including a known-totals test with hand-computed answers for
every card and a sentence count of 1 outside Definitions.

## 3. colour-access

Files: `src/render.ts`, `tests/render_test.ts`, `tests/palette_test.ts` (new).

- Harness and family tokens take the values in the design's Colour section, light and dark.
- `palette_test.ts` runs the CVD simulation and contrast checks at the design's thresholds.
- Chart columns and heatmap cells leave the tab order; hidden tables and figure labels carry the
  values; the tooltip hides on scroll and Escape; touch devices show the copy buttons.

Done when: `deno task gate` is green; tab stops in a chart card are the copy button, the switch and
the toggle only.

## 4. qa-docs

Files: `README.md`, `OUTLINE.md`, `assets/dashboard.png`, this file (deleted).

- Render the fixture; drive a real browser through Playwright (a tool for this pass only) to capture
  1440, 3440 and a true 375 in light and dark, plus forced colours, more contrast and reduced
  motion, and have a reader who sees images check: the lead figure is where the eye lands first, no
  page scroll at 375, both themes switch, no card half empty, harness pairs separable.
- Refresh the README screenshot from the fixture; replace OUTLINE section 4 and the open items
  (batches 2 and 3 close); list any follow-up.

Done when: the screenshot review reports no open issue ranked honesty or salience, docs match the
shipped page, and `deno task gate` is green.

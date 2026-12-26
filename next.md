# next.md: dashboard design review

Design: `docs/plans/2026-12-25-dashboard-design-review-design.md` (awaiting owner approval; nothing
is built before it). Phases run in order; every phase touches `src/render.ts` and
`tests/render_test.ts`, so each phase is one writer in its own worktree. The gate is
`deno task gate`.

## 1. honest

Files: `src/render.ts`, `tests/render_test.ts`.

- Lines tile prints AI lines of all lines.
- Every card heading states its window on screen; lead card and strip say all time.
- Months run oldest to newest in both column charts and the heatmap.
- Harness legend shows window counts; heatmap gets a month header and tiers scaled to the
  window maximum.
- Top harness tile and the month table's top-harnesses column never count Unattributed.
- No data reads a dash, never "0%" or "n/a".
- The generation month is marked partial; the GitHub-mode footnote moves into the lines
  definition.

Done when: `deno task gate` is green and its tests assert each line above on a fixed fixture.

## 2. answer-first

Files: `src/render.ts`, `tests/render_test.ts`.

- Lead card (the window's share at 44 px, its change against the twelve months before, the
  all-time share as a muted line, tooltip) and the three-tile hairline strip.
- One "Commits per month" card: radio switch By harness (default) / By model family, share
  toggle, month totals above columns, two windowed legends, hidden data tables.
- Compact heatmap on the chart's column grid: 18 px cells, month header, four tiers.
- By harness and Top models: bars scaled to the card maximum, share as text, Other fold,
  swatches on model rows.
- Family share legend becomes a family / commits % / lines % table.
- Month by month uses the chart window, tie rule, header tooltips; By repo truncates names.
- One closed Definitions block; subtitle shortened; empty state; phone and wide layout.

Done when: `deno task gate` is green, including a known-totals test with hand-computed answers
for every card and a sentence count of 1 outside Definitions.

## 3. colour-access

Files: `src/render.ts`, `tests/render_test.ts`, `tests/palette_test.ts` (new).

- Harness and family tokens take the values in the design's Colour section, light and dark.
- `palette_test.ts` runs the CVD simulation and contrast checks at the design's thresholds.
- Chart columns and heatmap cells leave the tab order; hidden tables and figure labels carry
  the values; the tooltip hides on scroll and Escape; touch devices show the copy buttons.

Done when: `deno task gate` is green; tab stops in a chart card are the copy button, the
  switch and the toggle only.

## 4. qa-docs

Files: `README.md`, `OUTLINE.md`, `assets/dashboard.png`, this file (deleted).

- Render the fixture; drive a real browser through Playwright (a tool for this pass only) to
  capture 1440, 3440 and a true 375 in light and dark, plus forced colours, more contrast and
  reduced motion, and have a reader who sees images check: the lead figure is where the eye
  lands first, no page scroll at 375, both themes switch, no card half empty, harness pairs
  separable.
- Refresh the README screenshot from the fixture; replace OUTLINE section 4 and the open items
  (batches 2 and 3 close); list any follow-up.

Done when: the screenshot review reports no open issue ranked honesty or salience, docs match
  the shipped page, and `deno task gate` is green.

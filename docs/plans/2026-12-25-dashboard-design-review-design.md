# Dashboard design review: the answer leads, and every number names its window

Date: 2026-12-25 Status: approved by the owner 2026-12-25; not yet built. Reviews that shaped it:
the dashboard-design skill's critique rules (read from a throwaway clone, not installed), a source
review of `render.ts` against a fixed fixture, a screenshot review of that fixture's page at 1440,
ultrawide, phone width and in dark mode, a builder check by a fresh reader, and an independent
design opinion from Muse. The screenshot pass had two limits: headless Chrome rendered the phone
shot at about 500 px, cropped to 375, and the light and dark files came out swapped. Both themes and
a narrow layout were still seen; the build's QA pass redoes them properly.

## Intent and why

The dashboard answers one question: how much of my work flows through AI agents, and which ones.
Today the answer (54% in the fixture) is one of four equal numbers, the largest object on the page
is a heatmap three times the height of a column chart, and several cards mix all-time and 12-month
numbers without saying which. The page is honest in its totals (the first review batch saw to that)
but not in its framing. This round makes the answer lead and makes every number name its window,
without changing what is measured or how attribution works.

## Who it is for

My call, not owner-ratified: both readings. The owner opens the page as a periodic personal check,
and the copy buttons exist to paste charts into a chat. So the page leads with one glanceable
answer, and every card still copies as a self-contained image with its title and window.

## Goals

- The AI-assisted share by commits over the window is the first thing the eye lands on, at any
  width, with its change against the twelve months before.
- Every chart, table and ranked card states its window on screen: all time, or the months it spans.
- Numbers that repeat across cards agree, and each number appears as a claim once.
- Months read left to right, oldest first, in both column charts and the heatmap.
- The heatmap is compact, has a month header, lines up with the chart above it, and uses its darkest
  tier.
- The page works at 375 px without sideways scrolling of the page, in dark mode, with keyboard only,
  and with JavaScript off.
- The copy buttons are reachable on touch devices.

## Non-goals

- No change to classification, `summarize`, sync, the CLI or the output path. `Totals` and `Summary`
  keep their shape; the dashboard reads the same data it reads today.
- No new dependencies, no CDN, no external assets, no stored state (no `localStorage`).
- No 3/6/12-month window toggle. The window stays the last 12 months ending at the latest month with
  commits.
- No problem rules or alert colours. This is a personal report, not a monitoring screen; nothing on
  it is a fault to act on, so warm or red marks stay out of it.
- No change to the share image or the copied card images beyond what the new layout traces.

## Anti-goals

- A number shown in two places with two values, or one value under an unstated window.
- A partial month drawn as if it were complete.
- Unattributed commits presented as a harness, anywhere.
- A percentage on a base under 5, shown in colour or as a delta. Plain shares in the tables and
  tooltips stay, under the existing rule: under 1% reads "<1%" and no base reads a dash.

## Constraints

- Repo standard: Deno 2 TS, `deno task gate` (fmt, lint, check, test), explicit types, no `any`, no
  lint ignores. Inline CSS and JS only.
- All user-facing strings: warm, plain, short sentences, no em dashes (the repo's
  communication-style rule). Where the dashboard-design skill asks for zero sentences on screen, the
  repo's voice wins: the definitions stay in the owner's words, in one place.
- Deterministic output: the same inputs give the same HTML byte for byte, the generated timestamp
  aside.
- The widget image export (`WIDGET_SCRIPT`) traces backgrounds, borders, radii, text, opacity and
  the Unknown hatch. New components must be drawn with those alone: no CSS gradients other than the
  hatch, no shadows on data, no SVG inside cards.
- The dashboard stays self-contained and dark-mode aware; zero-JS fallbacks keep every number
  readable.

## Approaches considered

1. **Honesty fixes only.** Correct the strings, windows and order; keep the layout. Cheapest, but
   the heatmap stays the largest object and the answer stays one tile among four. Rejected: it fixes
   what is wrong and leaves what is weak.
2. **Answer first (chosen).** Honesty fixes plus a restructure of the page's hierarchy: a lead
   figure, one column chart, a compact heatmap, one definitions block, an empty state, phone and
   wide layout. Chosen because the evidence shows the framing is the problem: the totals already
   agree, the page just does not lead with them.
3. **Rebuild in the skill's house style.** New tokens, target tiles, a leaderboard layout, a dark
   tooltip system. Rejected: its patterns are React + Tailwind, the repo's conventions (voice,
   brand-adjacent family colours, copy buttons) were settled in earlier rounds, and the change would
   be large for a personal report.

## Decisions (the owner's, as carried from earlier rounds)

- Attribution is trailer-only and deterministic; the dashboard reports and never guesses.
- The page names no folders or accounts.
- The monthly charts span one year, the same window the Month by month table shows.
- The voice of the notes is the owner's: warm, plain, short.
- The copy buttons put an image on the clipboard with a download fallback.

## My calls (not owner-ratified; flagged for the approval read)

### Windows

- **All time** means every month in `month_detail`.
- **The window** is the existing chart window, unchanged: up to 12 months ending at the latest month
  with commits, padded to at least 6 columns.
- **Partial month**: the last window month is partial when it equals the generation month. It is
  drawn at 55% opacity with "so far" in its tooltip. It is never compared as a full month.
- Every card heading carries its window at the right end, in the same small muted style the copy
  button's export footer already uses: "Jan to Dec 2026" for windowed cards, "Nov 2024 to Dec 2026"
  for all-time cards. The copy buttons move left of that label.

### Headline area

- One lead card: label "AI-assisted by commits, Jan to Dec 2026" (the window), the share at 44 px,
  and two small lines under it. The first is the change against the twelve months before the window,
  in grey with an arrow, "up 2 points against the 12 months before"; when either period holds fewer
  than 5 commits it reads the earlier share neutrally, "47% in the 12 months before", and when that
  period has no commits the line is omitted. The second, muted, is the all-time share, "54% all
  time". Its tooltip holds the exact counts for both periods. (Muse's argument, adopted: an all-time
  share barely moves as history accumulates, so the returning reader learns least from it; the
  window is the number that answers "how has my practice shifted".)
- Three tiles in one card, tiles divided by hairlines, report only (not selectable). All three are
  all time, and the strip carries one muted caption, "All time, Nov 2024 to Dec 2026", at its top
  right:
  - Commits: "1,551", sub "across 14 repos".
  - AI by lines: "54%", sub "166,592 of 307,653 lines changed". Today's text prints the all-lines
    total as if it were the AI share's base; this fixes it.
  - Top harness: the leading harness name, sub "189 of 839 AI-assisted commits". When the runner-up
    is within 3 percentage points, the sub reads "189 commits, Claude 185". The tooltip lists the
    top three with counts. Unattributed never counts as a harness.
- Zero commits: the lead figure and every tile value read an em dash ("–"), never "0%" or "n/a".

### One column chart

- The two stacked column charts merge into one card, "Commits per month", with a segmented switch
  built from two radio inputs and CSS only: **By harness** (default) and **By model family**. The
  share-of-month toggle stays and applies to both. No JS is needed for the switch; with JS off the
  harness view shows.
- A copied card image names its view in its title, "by harness" or "by model family", the same way
  it already names "share of month", so an image never depends on state the reader cannot see. (Muse
  argued for keeping both charts visible; the switch stays because two charts of the same twelve
  months was the repetition both reviews flagged, and the harness view is the default a returning
  reader always lands on.)
- Columns run oldest on the left to newest on the right. AI segments stack from the baseline;
  Unattributed sits on top in the neutral track grey, so the coloured lengths can be compared
  against zero. Unknown keeps its hatch.
- Each column prints its month total above it, in 11 px muted text. On widths under 560 px the
  totals drop to the tooltip.
- The legend sits under the chart and shows the **window** counts, so the legend sums to the
  columns. Its order is by window count, Unattributed last. Hover or focus still isolates a series
  across the chart, legend and heatmap.
- With **By model family** selected, a second legend replaces the first and shows the families'
  window counts, Unattributed last, so it too sums to the columns. The heatmap is harnesses by month
  and stays as it is under either view; isolation of a series spans chart, legend and heatmap in the
  harness view, and chart and legend in the family view.
- Each month's percentage (the "58%" under a column today) moves into the tooltip. The Month by
  month table carries it.

### Heatmap

- Rows are the harnesses in the legend's order, Unattributed last; columns are the window months,
  chronological, with a month header row.
- It shares the chart's column grid (the same 96 px label gutter and the same 12 tracks), so a
  column lines up with the column above.
- Cells are 18 px tall, 3 px radius, 3 px gap. No `aspect-ratio`, no 480 px minimum: the twelve
  columns fit at 375 px.
- Four tiers of one hue per row, scaled to the window's largest cell so the darkest tier is used: 0
  is the empty track, then up to 25%, 50%, 75% and above. The Less/More key uses the same tiers in a
  neutral hue, with each tier's threshold in its tooltip.
- The count prints in a cell when there are five rows or fewer; otherwise it is in the tooltip.

### Ranked cards (all time)

- "By harness" and "Top models" stay side by side and both say "all time". Rows keep the 3 px
  share-bar style, but each track is scaled to the largest value in its card, so the top row fills
  it; the share of all AI-assisted commits stays as text. Each Top models row carries its harness's
  colour swatch.
- Up to six series keep a colour. **Colours belong to names, not to rank:** each of the six named
  harnesses keeps its own hue in every run, and a run that lacks one of them leaves its hue unused
  rather than reassigning it. A harness outside the six (today `pensi-agent` and any other name a
  trailer carries) takes the first free named hue, in this fixed order: Cursor's, DSF's, PI's,
  Ollama/PI's, Codex's, Claude's. When none is free it joins the single "Other" series and row, in
  grey, named in the tooltip. When more than one unnamed harness needs a hue, the larger by all-time
  count chooses first. Unknown keeps the hatch; Unattributed stays neutral.
- The fold follows through **Top models**: a model row whose harness is in Other joins one "Other"
  row in that card too, so both cards' rows still sum to all AI-assisted commits. A model row's
  swatch is its harness's colour, grey for Other.

### Family share

- The two stacked bars stay (commits, lines changed). The legend under them becomes a compact table:
  family, share of commits, share of lines, each row with its swatch. That is the comparison the
  card is for.

### Tables

- Month by month shows exactly the chart window, the same months in the same order as the columns,
  padded months included, with a dash for a month with no commits. It stays newest first. Its "Top
  harnesses" column lists AI harnesses only, ranked by that month's count with ties broken by
  all-time rank, cut at three, so a tie at the third place is settled by that order and the column
  never grows. The header gets the shared tooltip. The column note under the table is removed; the
  header tooltips and the Definitions block carry the meanings.
- By repo: a repo name truncates with an ellipsis and shows in full on hover and focus. Below 760 px
  the mix column is hidden and the month stays on one line.

### Words on the page

- The subtitle shortens to one sentence plus the timestamp: "From the Co-Authored-By lines in your
  commits. Generated 2026-12-25 20:33."
- The two note blocks become one `<details>` element, closed by default, titled "Definitions",
  holding three short paragraphs in the owner's voice: what an AI-assisted commit is, what lines
  changed counts, and the three labels (Attributed, Unknown, Unattributed). The duplicated
  attribution paragraph goes.
- In GitHub mode the lines paragraph itself says lockfiles and generated files are included, so the
  separate footnote goes and nothing contradicts.

### Empty state

- With zero commits the page shows the lead card and one message card, then Definitions. No charts,
  heatmaps or empty tables. The message names the likely cause and the fix: in local mode "No
  commits matched your authors file. Check the patterns in it, then run gitstats again." In GitHub
  mode it also mentions signing in.

### Colour (review batch 2)

- Each harness has one hue, with a light and a dark value, starting from the Okabe-Ito set and then
  tuned. Checked with a CVD simulation while designing; the values below pass the test defined two
  bullets down.

  | Harness   | Light     | Dark      |
  | --------- | --------- | --------- |
  | Claude    | `#B34700` | `#E8752A` |
  | Codex     | `#00785A` | `#19B489` |
  | Ollama/PI | `#1A5FB4` | `#5A95E6` |
  | PI        | `#2F86B8` | `#7CC4EE` |
  | Cursor    | `#A8568A` | `#E39BC4` |
  | DSF       | `#6B3A1F` | `#B0704A` |
  | Other     | `#7D7D7D` | `#CBCBCB` |

  Unknown keeps the hatch, Unattributed the neutral.
- Families keep their brand-adjacent colours in light mode with tuned dark values: Anthropic
  `#D97757` / `#E7977A`, OpenAI `#0D8A6C` / `#0E9470`, Open-weight `#4463E0` / `#8BA0FF`, Google
  `#B8860B` / `#F2B705`, Unknown hatch, Unattributed neutral. The two charts never appear at once,
  so blue no longer means two things side by side.
- **The limit, stated plainly:** six hues cannot all stay far apart under red-green deficiency. Sky
  blue against purple and orange against green are the weak pairs; red-orange against amber
  collapses outright, so DSF is brown instead of amber. Colour is therefore never the only carrier:
  every segment sits at a fixed position in its stack, every row and legend entry is named, and
  every value is in a tooltip or a hidden table.
- `palette_test.ts` simulates deuteranopia, protanopia and tritanopia (Machado 2009 matrices) and
  asserts, in both themes: every pair of harness hues at least 12 apart in CIELAB and at least 25 in
  normal vision; every family pair at least 9 and 25; Other at least 10 from every harness hue; and
  every colour except the hatched Unknown at 3:1 or more against the card colour. The pair checks
  skip Unknown (a hatch carries it) and Unattributed (a neutral that is always labelled), and live
  in `src/palette.ts` and `tests/palette_test.ts`, which holds the values. The sets above meet these
  numbers today: the tightest margins, measured by that test, are Other against Cursor under
  deuteranopia (10.3 and 10.8), Codex against PI under tritanopia (13.0) and PI against Cursor under
  protanopia (13.0). A builder who changes a value reruns the test; the thresholds do not move.

### Accessibility (review batch 3)

- Chart columns and heatmap cells stop being individual tab stops. Each chart card gains a visually
  hidden table with the plotted values (months by harness or family; months by harness for the
  heatmap), and its `figure` keeps an `aria-label` naming the range, the peak month and the latest
  value. Pointer tooltips stay for the mouse.
- The shared tooltip hides on scroll and on Escape, and appears on focus for the legend and the
  column totals.
- Tables and bars keep visible focus rings; every copy button keeps its accessible name.
- Touch devices (`@media (hover: none)`) show the header and card copy buttons without hover.

### Width

- The page grows on large screens: 1080 px up to a 1439 px viewport, then up to 1480 px, widening
  with the viewport. Rows stay two cards where they are two today; no four-column rows.

## What is left to the builder

- The CSS for the radio switch, the hairline strip and the hidden tables.
- The exact tooltip sentences, in the repo's voice.
- The CVD simulation in `palette_test.ts` (Machado 2009 matrices are sufficient).
- CSS details: the radio switch's markup, the strip's hairlines, the hidden tables' class.

## Build plan (the gate is green at every step)

1. **Honest.** Lines tile text, window labels on every card, chronological months, windowed legend
   counts, heatmap month header and scaled tiers, top harness without Unattributed, dashes for no
   data, partial-month mark, the remote footnote folded into Definitions. Tests updated.
2. **Answer first.** Lead card and strip, the merged chart with its switch, the compact aligned
   heatmap, bars scaled to their maximum with text shares, the family share table, one Definitions
   block, the empty state, phone and wide layout.
3. **Colour and access.** Harness palette, `palette_test.ts`, hidden tables, fewer tab stops,
   tooltip scroll and Escape, touch copy buttons.
4. **QA and docs.** Known-totals test on a fixed fixture with hand-computed answers; screenshots at
   1440, 3440 and a true 375 in light and dark, reviewed by a reader who can see them; the README
   screenshot refreshed; OUTLINE section 4 and its open items replaced.

## Verification

- `deno task gate` green after each phase.
- Known totals: the fixture's totals are computed by hand in the test and every card is checked
  against them: lead figure, each tile, the legend sum equal to the column totals, each ranked
  card's rows summing to its total, the family share table, both tables.
- Words on screen: the subtitle, card headings, labels and the closed Definitions summary; the
  sentence count outside Definitions is 1.
- Screenshots: the eye lands on the lead figure first; no horizontal page scroll at 375
  (`scrollWidth === innerWidth`); the dark page switches by the page's own media query.
- The screenshot pass drives a real browser through Playwright rather than headless Chrome's window
  size, which enforces a minimum width and ignored the dark scheme flag. Playwright's emulation
  covers what this page must survive, each captured once: a 375 viewport, the dark colour scheme,
  `prefers-contrast: more`, forced colours and reduced motion. Playwright is a tool for the pass
  only; it is not a dependency of the dashboard or of the gate.

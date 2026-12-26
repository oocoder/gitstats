# gitstats

A read-only dashboard of how much of your git history was co-authored by AI harnesses and models.

By default, it reads your GitHub repositories over the network, then writes one self-contained HTML
file. Nothing is uploaded, and nothing in your repos is modified.

![Dashboard](assets/dashboard.png)

_Fixture data, not a real scan._

## The convention it measures

When an agent helps with a commit, the commit message ends with exactly one co-author line:

```
Co-Authored-By: <harness> (<model>) <vendor address>
```

Examples:

```
Co-Authored-By: Claude (opus 5.5) <noreply@anthropic.com>
Co-Authored-By: Codex (gpt-6.2 astra) <noreply@openai.com>
```

The address is the vendor's own, not yours. GitHub matches a trailer to an account by email, so the
vendor address credits the vendor's account (for example `claude` or `codex`) instead of a person.

**Which commits count.** Only commits whose author email matches one of your patterns are counted,
so the numbers describe your work and not your teammates'. Patterns live in
`~/.config/gitstats/authors.txt`; without that file, only the address in your git config counts, and
the run says so. The same commit found in two clones is counted once, by SHA.

**Missing labels.** A commit with no trailer is Unattributed. A trailer that names an unrecognized
harness or model is counted as Unknown. Nothing is inferred from anywhere else.

**Deterministic by design.** The utility reports what commit trailers say and never guesses. The
same repos and the same authors file give the same output byte for byte, with the generated
timestamp as the only difference. In GitHub mode the sync cache is another input; clear it to
recompute everything from scratch.

**Unattributed.** No co-author line, no attribution. Git cannot say why; the dashboard does not
speculate.

## Install

Requires [Deno 2](https://deno.com).

```sh
deno install -g --name gitstats \
  --allow-read --allow-write --allow-net=api.github.com --allow-run=git,open,gh \
  --allow-env=HOME,GITSTATS_AUTHORS,TMPDIR,TMP,TEMP,GITHUB_TOKEN \
  https://raw.githubusercontent.com/oocoder/gitstats/main/src/main.ts
```

If you installed an earlier version, run the same command again with `--force`: it replaces the old
launcher, and the old one stops at a Deno permission prompt for `gh`.

Permission flags go before the URL. `gitstats` lands in `~/.deno/bin` by default (or
`$DENO_INSTALL_ROOT/bin`), so make sure that directory is on your `PATH`. The scoped permissions
mean the tool can read and write files, contact `api.github.com`, run `git`, `open` and `gh`, and
read the listed environment variables. `gh` is used for sign-in.

To uninstall:

```sh
deno uninstall -g gitstats
rm -rf "${TMPDIR:-/tmp}/gitstats"   # the dashboard and the sync cache, if you want them gone
```

Your authors file, `~/.config/gitstats/authors.txt`, is yours; the tool never writes to it.

## Usage

```sh
gitstats                 # sync GitHub and write the dashboard
gitstats --local [DIR]   # scan local repos; DIR defaults to ~/projects
gitstats --local=DIR     # the same, in one word
gitstats --help          # also -h, anywhere on the line
gitstats --version       # also -V and -v
```

The default command syncs all repositories you can access through GitHub GraphQL, then writes
`$TMPDIR/gitstats/ai-contribution.html` and opens it in your browser. Sign in with `gh auth login`
or set `GITHUB_TOKEN`. The first sync takes a few minutes. Later runs use an incremental cache in
`$TMPDIR` and take seconds. To scan checked-out repos instead, run `gitstats --local [DIR]`. A
directory without `--local` is a usage error. Local mode defaults to `~/projects` and scans to depth
3. Output and cache files are ephemeral; the OS purges tmp directories.

**Terminals and pipes.** The dashboard opens in your browser only when gitstats is run in a
terminal. When its output is piped or redirected it writes the file and prints its path, nothing
more. Progress, warnings and errors go to standard error; standard output carries one line,
`wrote
<path>`, so a script can read the path with `gitstats | cut -d' ' -f2-`.

**Exit codes.** 0 means the dashboard was written. 1 means nothing was written: there were no repos
under the directory, or some repos could not be read and nothing else could be shown, or something
unexpected went wrong. 2 means the command line or the authors file could not be used. When some
repos could not be read but others could, the page is written, the run exits 0, and standard error
says how many repos are missing and to run it again.

**Known data differences.** GitHub mode counts commits on default branches only; commits reachable
only from other branches are not included. It uses aggregate GitHub line counts, so lockfiles and
other generated files count remotely even though local mode filters them out. The remote page
explains these differences.

The dashboard shows:

- A lead card with the AI-assisted share of commits over the latest 12 months, its change against
  the 12 months before, and the all-time share underneath.
- A strip of three all-time tiles: commits and repos, the AI share of lines changed, and the top
  harness.
- One commits-per-month card with a switch between stacked columns by harness and by model family,
  and a share-of-month toggle on the card. The legend under the chart counts the same months as the
  columns, and a heatmap of harnesses by month sits beneath it on the same month grid.
- A month-by-month table covering exactly the same months as the chart.
- Ranked cards for harnesses and top models, all time, with bars scaled to the card's leader. Up to
  six entries keep their own rows; anything past that shares one grey Other row.
- A model family share card, all time, comparing commits with lines changed.
- A repo table.
- A fixed colour per harness name, kept from run to run, with grey for the shared Other row, a hatch
  for Unknown and a neutral colour for Unattributed. The colour set is checked so that neighbouring
  colours stay apart for the three common kinds of colour-blind vision, in both themes. Light and
  dark themes follow your system setting, and the layout adapts to desktop, wide and phone screens.
- Keyboard and screen reader access: the page has few tab stops, every chart has a data table, and a
  keyboard user opens it on the card with that chart's "Data table" toggle. The view switch works
  with the arrow keys, and motion turns off with your system's reduced motion setting.
- One closed Definitions block at the foot of the page.
- A hover-only copy button in the header: it puts a summary card image on your clipboard, or
  downloads it where the clipboard is out of reach, ready to paste into a chat.
- A hover copy button on every widget card as well, pinned to the right end of each heading row: it
  copies that chart or table as an image, with its own title and the months it covers.

Every card heading names its window. The chart, its heatmap and the month table cover the 12 months
up to the newest month with commits (fewer on a short history). The lead card's change line compares
those months with the 12 months before them. A number with no data reads a dash.

It is plain HTML with inline CSS and JS, so it works offline and you can open it from disk.

Version 0.6.0 follows the Command Line Interface Guidelines: it says when a sync is incomplete,
stops when it cannot tell whose commits to count (add `.*` to the authors file to count every
commit), prints progress on stderr and the written path on stdout, suggests the right flag for a
typo, and exits 1 when nothing was found. Version 0.5.0 flips the default from local scanning to
GitHub sync. Use `--local [DIR]` for the old local scan. Version 0.4.0 (the public debut; earlier
internal revisions existed) removed the text report, `--json`, `--per-repo`, `--since`, `--author`,
`--html`, `--scan`, the `ai` subcommands and the older command names. If you used any of those, pin
3.0.0.

## Configuration

**Authors file.** `~/.config/gitstats/authors.txt` holds one regular expression per line, matched
against the commit author email. Lines starting with `#` are comments. Set `GITSTATS_AUTHORS` to
point at a different file. Local mode accepts regex patterns. GitHub mode needs each line to be a
plain email address, with optional regex escaping such as `me@example\.com`.

There is no built-in default for whose commits count. Without an authors file, gitstats counts the
address in your global git config (`git config --global user.email`) alone and says so on standard
error, so add a file as soon as you have more than one address. If `GITSTATS_AUTHORS` points to a
file that cannot be read, or there is neither a file nor a git config address, the run stops with
exit code 2 and says what to do. A pattern that is not a valid regular expression stops the run with
exit code 1. When no commit matches your addresses, the dashboard is still written, with zeros, and
the run says to check the file.

```
# my addresses
^me@example\.com$
^12345\+me@users\.noreply\.github\.com$
```

**Determinism.** Attribution depends only on the repos and the authors file. The same inputs give
the same output byte for byte (timestamp aside); GitHub mode adds the sync cache as an input.

## Privacy

Processing and the dashboard run locally. GitHub mode reads repo and commit data from GitHub over
the network; it does not upload data. There is no telemetry. Your authors file lives outside this
repo, under `~/.config`. The dashboard is a file on your disk; whether to share it is up to you, and
it contains repo names and commit counts, so look before you send it.

## Contributing

The code standard:

- Follow all formatting and linting rules defined in `deno.json`.
- Explicit TypeScript types for parameters and return values; avoid `any`.
- Before finishing any change: run `deno fmt` on modified files, `deno lint` (zero warnings), and
  `deno check src/ tests/` (zero type errors).
- `deno task check` is the single verification entry; `deno task gate` runs check plus tests.
- No `// deno-lint-ignore` bypasses.
- Keep the dashboard self-contained: inline CSS and JS only, no CDN or external assets.

Logic stays pure (classify, summarize, render, git) with one impure CLI seam in `src/main.ts`. Tests
live in `tests/`. See `OUTLINE.md` for the developer map.

Commits follow the same convention the tool measures: end each commit message with one
`Co-Authored-By: <harness> (<model>) <vendor address>` line when an agent helped.

## License

[MIT](LICENSE). Copyright (c) 2026 Alex Maldonado.

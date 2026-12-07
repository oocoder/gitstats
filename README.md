# gitstats

A local, read-only dashboard of how much of your git history was co-authored by AI harnesses and
models.

It reads your git history and the session logs that Claude Code, Codex and pi keep on your machine,
then writes one self-contained HTML file. Nothing is uploaded, and nothing in your repos is
modified.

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
`~/.config/gitstats/authors.txt`. The same commit found in two clones is counted once, by SHA.

**Missing labels.** If a commit has no trailer, or the trailer says "unknown", gitstats looks the
commit up in the session logs (git's `[branch sha] subject` output as recorded by the agents) and
infers the harness and model from there.

**Unattributed.** No trailer and no surviving log evidence puts a commit in the Unattributed bucket.
Git cannot tell the causes apart: your own hand edits, agent commits whose logs have expired, and
agent commits from a harness that never wrote the line all land here.

## Install

Requires [Deno 2](https://deno.com).

```sh
deno install -g --name gitstats \
  --allow-read --allow-write --allow-run=git,rg,open \
  --allow-env=HOME,GITSTATS_AUTHORS,TMPDIR,TMP,TEMP \
  https://raw.githubusercontent.com/oocoder/gitstats/main/src/main.ts
```

Permission flags go before the URL. `gitstats` lands in `~/.deno/bin` by default (or
`$DENO_INSTALL_ROOT/bin`), so make sure that directory is on your `PATH`. The scoped permissions
mean the tool can read files, write files, run only `git`, `rg` and `open`, and read only the
`HOME`, `GITSTATS_AUTHORS` and temp-dir environment variables. It has no network permission. `rg`
(ripgrep) must be installed for session-log inference.

## Usage

```sh
gitstats [DIR]       # DIR defaults to ~/projects
gitstats --help
gitstats --version
```

One command does everything: it rebuilds the session-log index, scans every git repo under `DIR`,
writes the dashboard to `$TMPDIR/gitstats/ai-contribution.html`, and opens it. While it works it
says what it's doing: the index build, the repo count, each repo as it's read. Output is ephemeral:
the OS purges tmp directories. Usage errors go to stderr with exit code 2; a missing `DIR` fails
fast with a hint instead of writing an empty dashboard.

The dashboard shows:

- Headline KPIs for AI-assisted work.
- A hover-only copy button in the header: it puts a summary card image on your clipboard, or
  downloads it where the clipboard is out of reach, ready to paste into a chat.
- A hover copy button on every widget card as well, pinned to the right end of each heading row: it
  copies that chart or table as an image, with its own title and the months it covers.
- Commits per month, stacked by model family, over the last year.
- Harness usage per month, with a counts/share toggle and a harness by month heatmap.
- A month-by-month table.
- A repo table.

It is plain HTML with inline CSS and JS, so it works offline and you can open it from disk.

Version 0.4.0 (the public debut; earlier internal revisions existed) removed the text report,
`--json`, `--per-repo`, `--since`, `--author`, `--html`, `--scan`, the `ai` subcommands and the
older command names. If you used any of those, pin 3.0.0.

## Configuration

**Authors file.** `~/.config/gitstats/authors.txt` holds one regular expression per line, matched
against the commit author email. Lines starting with `#` are comments. Set `GITSTATS_AUTHORS` to
point at a different file.

```
# my addresses
^me@example\.com$
^12345\+me@users\.noreply\.github\.com$
```

**Session logs read:**

| Harness     | Directory              |
| ----------- | ---------------------- |
| Claude Code | `~/.claude/projects`   |
| Codex       | `~/.codex/sessions`    |
| pi          | `~/.pi/agent/sessions` |

**Index.** The log lookup is cached in `$TMPDIR/gitstats/session-index.json` and rebuilt on every
run. Claude Code keeps roughly 30 days of logs, so older untagged commits can no longer be inferred.

## Privacy

Everything runs locally. There is no telemetry and no network access. Your authors file lives
outside this repo, under `~/.config`. The dashboard is a file on your disk; whether to share it is
up to you, and it contains repo names and commit counts, so look before you send it.

## Contributing

The code standard:

- Follow all formatting and linting rules defined in `deno.json`.
- Explicit TypeScript types for parameters and return values; avoid `any`.
- Before finishing any change: run `deno fmt` on modified files, `deno lint` (zero warnings), and
  `deno check src/ tests/` (zero type errors).
- `deno task check` is the single verification entry; `deno task gate` runs check plus tests.
- No `// deno-lint-ignore` bypasses.
- Keep the dashboard self-contained: inline CSS and JS only, no CDN or external assets.

Logic stays pure (classify, summarize, render, index, git) with one impure CLI seam in
`src/main.ts`. Tests live in `tests/`. See `OUTLINE.md` for the developer map.

Commits follow the same convention the tool measures: end each commit message with one
`Co-Authored-By: <harness> (<model>) <vendor address>` line when an agent helped.

## License

[MIT](LICENSE). Copyright (c) 2026 Alex Maldonado.

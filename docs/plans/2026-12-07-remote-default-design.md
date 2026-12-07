# Remote-default design: GitHub sync as `gitstats` no-argument mode

Date: 2026-12-07 Status: awaiting owner approval Reviews that shaped it: claude architecture review
(code-verified, report 22), gask API verification with sources (reports 23 and 25), muse UX ideation
(report 24), plus first-party checks against the GitHub GraphQL reference and this repo.

## Intent and why

`gitstats` answers "how much of my work flows through AI agents?" Today it only sees repos checked
out under a local folder. Devs delete or archive local checkouts while the commit history stays on
GitHub, so the local-only answer is incomplete. The owner ruled: the remote view is the product's
default, and the local scan stays as the explicit focused mode.

The remote mode syncs the authenticated user's commits from GitHub's GraphQL API into the same
dashboard, incrementally: a few minutes once, seconds after.

## Goals

- `gitstats` (no arguments) syncs from GitHub and writes the same dashboard.
- Local scanning is explicit (owner ruling): `gitstats --local [DIR]`, DIR defaulting to
  `~/projects`, keeps today's local-scan behavior byte-for-byte. A bare positional directory without
  the flag is a usage error that points to the new form; local mode must be asked for by name.
- Remote commit data flows through the SAME classification and rendering pipeline (`analyzeCommit`
  -> `summarize` -> `renderHtml`).
- Incremental sync: second and later runs touch only repos whose default branch head changed.
- The local dashboard stays pixel-identical; only remote-mode pages carry new chrome (mode badge,
  sync receipt, one footnote).

## Non-goals

- No new login screens or stored credentials. Tokens come from `gh auth token` or `GITHUB_TOKEN`
  (device-code flow is a possible future upgrade).
- No hosts other than github.com in remote mode.
- No per-file line stats remotely (no lockfile, binary, or 5,000-line bulk filter). Aggregate
  `additions + deletions` only.
- No public/private filter flags (owner deferred to a future upgrade).
- No mirror clones, no SQLite, no new jsr dependencies.

## Anti-goals

- The resting local dashboard changes appearance.
- Remote mode double-counts squash-merged or merge-commit lines.
- A rate-limited or interrupted sync loses progress or silently drops repos.

## Constraints

- Repo standard: Deno 2 TS, `deno task gate` (fmt, lint, check, test), explicit types, no `any`, no
  lint ignores. Inline JS only in the dashboard.
- CLI is versioned: flipping the no-argument default is a breaking change, so bump to 0.5.0 and say
  so in the README and help text.
- All user-facing strings: warm, plain, short sentences, no em dashes (`communication-style`).
- GitHub API budget: 5,000 GraphQL points/hour (user token); secondary limits 100 concurrent
  requests and 2,000 points/minute; 10-second server timeout returns 502/504 and deducts extra
  points the next hour.
- `deno.json` `run` task gains `--allow-net=api.github.com`, `gh` in `--allow-run`, and
  `GITHUB_TOKEN` in `--allow-env`. OUTLINE's "Nothing is uploaded" wording changes: remote mode
  reads from GitHub over the network.

## Approaches considered

1. **GraphQL incremental sync (chosen).** Zero disk, seconds on repeat runs, one token. The industry
   uses clone farms (Sourcegraph gitserver, Pluralsight Flow ingestion) when it has always-on
   servers; for a personal CLI the incremental API pattern is the established fit.
2. **Mirror clones + existing scanner.** Exact parity including per-file stats, any host. Rejected
   for a personal laptop: first sync 20-60 minutes, 1-5 GB disk, a cache to keep fresh, and it still
   needs API enumeration to discover repos.
3. **Hybrid (remote coverage, local fidelity where checkouts exist).** Natural v2 once remote mode
   exists; deferred to keep v1 small.

## Decisions (the owner's, as made)

- Remote is the default mode; local is the focused mode for recent work.
- Coverage: every repo the user has access to (owned, collaborator, org member): no archived,
  private, or public filters. Owner ruling: all repos now, YAGNI; archived repos are included
  because their history is part of the user's story and, with the head-oid skip below, they cost
  nearly nothing after the first sync.
- Public/private/archive filters: future upgrade, not now.
- Auth ordering: `gh auth token` first, `GITHUB_TOKEN` fallback, friendly error naming both.

## My calls (not owner-ratified; flagged for the approval read)

- **Module layout** (claude review, verified against the code):
  - `src/commit.ts` (new, pure): `RawCommit` (sha, email, month, body, lines) and
    `analyzeCommit(raw, authorRe, index)` holding today's `git.ts:77-108` logic verbatim, so local
    and remote share one classifier.
  - `src/git.ts`: `repoCommits` becomes git-log -> `RawCommit[]` -> `analyzeCommit`. Everything else
    unchanged.
  - `src/collect.ts` (new, pure): oid dedupe + per-repo `summarize`, lifted out of `scanRepos`.
  - `src/github.ts` (new): GraphQL client behind a `Fetcher` seam with 502 backoff (page 50 -> 25 ->
    10), `rateLimit` tracking, `resolveToken()`, and narrow `unknown` parsers. Never calls the
    global `fetch` directly.
  - `src/sync.ts` (new): cache load/save, `syncRemote`, and a `remoteRaw` iterator feeding
    `analyzeCommit`.
  - `src/main.ts`: `CliArgs` union `{ mode: "local"; dir } | { mode: "remote" }`; `CliIo` gains
    `fetch?`, `token?`, `remoteCache?`, `sleep?` seams. Shared: session-index build, summarize,
    render, write.
- **Author filter pushed down to the API** (claude must-fix): query
  `history(author: { emails: [...] })` so org repos don't force downloading every commit by every
  author. The email list comes from the authors-file identities BEFORE they're joined into the local
  regex, PLUS the DSF bot address (`ops-bot@pensi.work`) which local mode counts via the author
  regex. Cost model: roughly one point per repo page plus one per 50 of the user's commits.
- **Merge commits**: fetch `parents { totalCount }`, drop `> 1`. Local mode is `--no-merges`
  (`git.ts:65`); this matches it. Not a compromise, a rule.
- **Month bucketing**: `author { date }` (the author date with its original UTC offset, matching
  local `%ad`), first 7 chars. NOT `committedDate` (rebases shift it) and not UTC-normalized dates.
- **Session-log inference is kept in remote mode.** Verified: the session index is built from
  `~/.claude/projects`, `~/.codex/sessions`, `~/.pi/agent/sessions` (`index.ts:15-19`), not from
  repos; `lookup(sha, subject)` needs only the oid and subject line, and `buildSessionIndex()` runs
  before scanning in both modes. Earlier belief that inference is lost remotely was wrong.
- **2026-12-07 update, owner ruling: this call is overruled.** Observation showed attribution
  flipping between runs on identical input (nondeterministic, because the index depends on mutable
  and expiring agent session logs). Session-log inference is removed entirely; the rule is now
  trailer only: a commit is what its `Co-Authored-By` line says, missing or weak labels stay
  Unattributed or the label itself, deterministically. The bot email rule (deterministic on the
  author email) stays.
- **Incremental sync without `since` and without stored cursors** (claude pattern, since `since`
  semantics are officially undocumented):
  1. Repo listing returns `defaultBranchRef { name target { oid } }` per repo. Head oid unchanged ->
     skip the repo entirely.
  2. Head changed -> walk history newest-first, stop after the first page where every oid is already
     cached.
  3. Reconcile with the author-filtered `history.totalCount`; a mismatch with the cached count
     triggers a full refetch of that repo (catches force-pushes and default-branch changes; the
     stored branch name also triggers a full refetch when it changes).
- **Repo enumeration query**:
  `viewer.repositories(affiliations: [OWNER,
  COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR,
  ORGANIZATION_MEMBER], isArchived: false, first: 100)`
  (gask-verified enum and dual-parameter requirement; both must be set or org repos silently
  vanish). Keys are the repository node `id`; display name is `nameWithOwner`, refreshed each
  listing (handles renames). Repos that vanish from the listing are dropped, like a deleted clone in
  local mode. Forks are included by default; cross-repo oid dedupe prefers non-forks first.
- **Cache**: JSON at `$TMPDIR/gitstats/github-sync.json`, mode 0600 (it holds private repo commit
  messages), written atomically (temp file + rename) after each repo. Schema:
  `{ version: 1, login, repos: { [nodeId]: { name, branch,
  head, count, commits: [{oid, email, date, message, additions, deletions}] } } }`.
  Raw commits are stored, not classified rows; classification happens at render time through
  `analyzeCommit` so classifier changes apply to cached data. Wrong `version` or `login` -> discard
  the cache. Disposable by design: the OS purges `$TMPDIR`, which doubles as a periodic full
  refresh.
- **Failure handling** (claude ranking + muse strings):
  - Rate limit: stop before `remaining` hits zero; a 403/429 with `retry-after` of 60 seconds or
    less waits once; longer stops the sync, renders from cache, prints "GitHub asked us to pause, so
    your progress is saved and you can resume in a few minutes." Rerun resumes for free.
  - 502/timeout: backoff with shrinking page size; after 3 tries the repo keeps its cached data and
    is named in the final line. About 4 repos in parallel, well under the 100-concurrent limit.
  - Per-repo FORBIDDEN (SAML SSO, OAuth restrictions): parse `errors` alongside `data`; skip and
    count. The final line prints the breakdown ("listed N repos (X owned, Y collaborator, Z org)")
    so a missing org is visible.
  - Empty repo (`defaultBranchRef` null): skip silently.
  - No gh / no token: exit 1 with "I could not find your GitHub login tool, so please install it and
    sign in, then try again." / "I could not find your GitHub sign-in, so please sign in and try
    again." (both name the two paths).
- **Terminal UX** (muse, adopted): one live-updating line during sync ("Syncing from GitHub... 12
  repos checked, 3,410 commits found."), a first-run hint line ("First sync takes a few minutes.
  Later syncs take seconds."), and distinct finish lines: "Done. Found 18,204 commits across 42
  repos. Your dashboard is ready." then "Done. Added 37 new commits. Your dashboard is updated."
- **Dashboard chrome (remote pages only)**: a small LOCAL/GITHUB badge and a sync receipt under the
  header ("Last synced Dec 7, 2026 at 2:02 PM. Checked 42 repos. Added 37 new commits. 18,167
  already saved."). The scope line reads `GitHub sync · default branches` and names no folders or
  accounts. Local pages stay byte-identical (no badge, no receipt). **Overruled 2026-12-07 after
  shipping:** the badge and the receipt were chrome, not facts, and both were removed. The remote
  page now carries only the footnote below, plus a caveat line when a sync could not finish. The CLI
  keeps its own operational progress lines.
- **Footnote on remote pages** (reworded after the inference correction): one line at the bottom:
  "In GitHub mode, commits are counted on default branches only, and line counts include lockfiles
  and other generated files that local mode filters out." The share card still draws no scope.
- **Non-default-branch commits are invisible remotely; local mode scans `--all`.** Stated in the
  footnote and OUTLINE, not hidden.
- **Squash merges**: keep parsing the message text through the shared classifier. Duplicate
  `Co-authored-by` trailers collapse because attribution is per commit; the "first trailer names the
  primary harness" rule stands. GitHub's native `Commit.authors` is noted as a future cross-check,
  not used.
- **Author patterns vs the API filter** (builder-check gap): the authors file holds one regex per
  line. Literal emails (regex-escaped or plain, like `dev@yourdomain\.com`) are pushed down to the
  API. A genuinely non-literal pattern cannot be represented as an email list, so remote mode exits
  with a message naming the offending pattern and explaining GitHub mode needs plain email
  addresses. The git-config fallback email is always a literal. Local mode is unaffected.
- **Force-push with an unchanged author-filtered count** (builder-check gap): when the branch head
  changed, the walk uses two shapes. If the first history page contains at least one cached oid, it
  is a fast-forward: stop at the first all-cached page. If the first page is entirely uncached, it
  is a suspected rewrite: walk to completion and REPLACE the repo's commit set (cached oids not seen
  again are dropped). A `totalCount` mismatch forces the same full-replacement walk. Rewrites are
  rare and cost one repo's walk each.
- **FORBIDDEN repos keep their cached commits** (builder-check gap): a repo listed but access-denied
  during this sync keeps its previously fetched data (fetched under a token that could see it), is
  named in the progress line as skipped this run, and its cache stays for future runs. The rule is
  listing presence: a repo that disappears from the listing is dropped, like a deleted clone; a repo
  still listed but unreadable keeps its history.

## Known data differences, remote vs local (documented, not "bugs")

| Difference                                     | Cause                                       | Where it shows                                  |
| ---------------------------------------------- | ------------------------------------------- | ----------------------------------------------- |
| lines higher (lockfiles, binaries, bulk files) | no per-file stats                           | lines KPI, family share, month table, by-repo % |
| commit counts usually lower                    | default branch only vs `--all`              | every chart                                     |
| inferred attributions                          | SAME (session index is local in both modes) | none                                            |

## What the build must verify with a live probe first (riskiest assumptions)

Claude and gask flagged these as undocumented; each gets one `gh api graphql` probe against a real
repo BEFORE the client is finalized, recorded as one line in OUTLINE:

1. Does `history(since:)` filter by committer or author date, and is the bound inclusive? (The
   design avoids `since` for correctness, so this is informational.)
2. Does `author { date }` keep the original offset (to match `%ad`)?
3. Does `history(author: { emails: [...] })` match the local author regex's set exactly, and does
   `totalCount` respect the filter cheaply? This is THE load-bearing assumption for both cost and
   parity.
4. `GitActor` email matching: case sensitivity, list-size caps.
5. Do `Commit.additions/deletions` return 0 on merge commits (we filter them anyway; informational)?
6. The `rateLimit.cost` of the listing query and a history page.
7. `gh auth token` exit code and output when not logged in.

## Build plan (the CLI works at every step)

1. **Extract the shared seam, no behavior change.** `src/commit.ts`, `src/collect.ts`, `src/git.ts`,
   `src/main.ts`. Gate green with existing tests unchanged plus new `analyzeCommit` units;
   regenerate the local dashboard before and after and diff (ignoring the generated timestamp):
   byte-identical.
2. **Live probe, then the GitHub client (unwired).** `src/github.ts` + `tests/github_test.ts` with
   fixtures copied from real probe responses. Gate green; probe answers recorded in OUTLINE.
3. **Sync and cache.** `src/sync.ts` + `tests/sync_test.ts`: first sync, unchanged head (zero
   history calls), fast-forward, force-push (`totalCount` mismatch -> refetch), rename, deletion,
   502 then success, rate limit -> partial render, cache round-trip, version mismatch.
4. **Flip the CLI and bump to 0.5.0.** Mode union (`--local [DIR]` per the goals section; a bare
   positional dir is now a usage error), HELP and VERSION text, the auth error, scope line, badge,
   receipt, footnote; `deno.json` permissions; `cli_test.ts` (`parseCli([])` is now remote); README
   and OUTLINE updated (the "Nothing is uploaded" line changes meaning). Verification: gate green,
   remote `run()` with a fake fetcher writes a dashboard, and one real run compared against a local
   scan of a cloned repo matches commit counts on the default branch with line differences explained
   by lockfiles.

## Test strategy without the network

- `run()` in remote mode requires `io.fetch`; it must never fall back to the global fetch (tests run
  `-A`, so the seam is the only safeguard).
- Typed TS fixture responses routed on operation name + variables (`tests/fixtures/github.ts`).
- The parity test is the key regression guard: the same fixture commit goes through the local
  pipeline and the remote pipeline; `ai`, `month`, `inferred` must match, only `lines` may differ.

## Left to the builder

- Exact GraphQL query text (fields per claude's layout, probe-confirmed).
- Progress-line internals for the single updating terminal line.
- The badge/receipt/footnote markup inside `render.ts`, remote mode only, following the existing
  style tokens.

## Probe notes (2026-12-07, live against the real account)

Run by the orchestrator after the client landed (the worker sandbox could not reach the keyring).
All numbers are measured on the real account, aggregates only:

- **Enumeration works and both parameters are required.** With `affiliations` AND
  `ownerAffiliations` set to `[OWNER, COLLABORATOR, ORGANIZATION_MEMBER]`: 58 repos, one page
  (first: 100), two distinct owners (org repos present). Without `ownerAffiliations`: 39 repos. The
  research claim is confirmed on the real account: omitting it silently loses 19 org repos.
- **Archived repos are included by default**: 3 archived, 4 forks, 0 without a default branch. No
  filter is applied, per the owner's all-repos ruling.
- **Email-filtered history parity is exact.** `history(author: { emails: [e] })` on the gitstats
  default branch returns totalCount 67, identical to local `git log main --author=<e>`; 14 of those
  are merges, filtered on both sides by parents. `totalCount` respects the filter cheaply.
- **`author { date }` keeps the original offset** (`2026-12-07T16:23:24-05:00` vs committedDate in
  Z), so the YYYY-MM month slice matches local `%ad`.
- **`viewerPossibleCommitEmails` does not exist** on the GraphQL `User` type (undefinedField). The
  research claim was wrong; the design never depended on it, the email list stays sourced from the
  authors file.
- **Point cost**: 1 point per query as expected; budget went from 5000 to 4999 after enumeration. 58
  repos fit one repositories query; per-repo history is 1 point per 100 commits per page.
- **endCursor is present even when hasNextPage is false**, so the client's cursor guard is safe.

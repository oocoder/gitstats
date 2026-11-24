# ai-stats

How much of my code each AI harness and model helped write, across every repo
under `~/projects` (both @oocoder and Pensi-Work). Local only: it reads git
history and agent session logs on this machine and writes a self-contained HTML
dashboard. Nothing is uploaded.

---

## 0. Use

```sh
ai-dashboard              # rebuild the log index, rescan ~/projects, write + open the dashboard
ai-dashboard ~/some/dir   # scan a different folder
git ai-stats              # text report for the current repo
git ai-stats --scan ~/projects --per-repo   # per-repo breakdown
git ai-stats --json       # machine-readable
git ai-stats --build-index                  # refresh the session-log index only
```

`git ai-stats` isn't a built-in git command: git runs any `git-<name>` program on
PATH as `git <name>`. `ai-stats` is the same script under a shorter name. All three
(`ai-stats`, `git-ai-stats`, `ai-dashboard`) are symlinked from `~/.local/bin` to this folder.

Output: `~/.local/share/ai-stats/ai-contribution.html` (dashboard) and
`~/.local/share/ai-stats/session-index.json` (log index).

---

## 1. The convention it measures

Every commit ends with exactly one AI co-author line, when an agent helped:

```
Co-Authored-By: <harness> (<model>) <vendor address>
e.g. Claude (opus 5.5) <noreply@anthropic.com> · Codex (gpt-6.2 astra) <noreply@openai.com>
     Ollama/PI (glm-5.3) <noreply@pensi.work> · Ollama/DSF (glm-5.3) <noreply@pensi.work>
```

- The address is the vendor's, so GitHub credits the vendor's account
  (`noreply@anthropic.com` -> `claude`, `noreply@openai.com` -> `codex`, both
  checked against GitHub). Harnesses with no vendor account (PI, DSF) use
  `noreply@pensi.work`, which credits no account. Classification reads only the
  `<harness> (<model>)` name, so the address never changes the stats.
- The author is me (GitHub noreply email), so commits count on my profile.
- The rule lives in `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` and
  `~/.pi/agent/AGENTS.md`. pi-swarm and pi-letsgo set `AGENT_COAUTHOR` themselves
  (Pensi-Work/pi-swarm@9e57de0). DSF support is Pensi-Work/dark-software-fab#443.

---

## 2. How it classifies a commit

1. **Declared:** parse `Co-Authored-By:` lines (also old ones written with a
   literal `\n`), normalize ~40 historical labels (`Claude Opus 5.5`,
   `GPT-5.6 Sol`, `glm-5.3:cloud`, `unknown`, ...) into `<harness> (<model>)`.
   Bare `GPT-*` labels map to Codex (every log-verified case was Codex).
2. **Inferred:** if the label is missing or "unknown", look the commit up in the
   session-log index: git's own `[branch sha] subject` output in Claude Code,
   Codex and pi logs shows which harness created it, and the log's model field
   gives the model. Matched by SHA, then by unique subject.
3. **Bot authors** (DSF resolver identities) count as `DSF (unknown model)`.
4. Otherwise **No AI**: no line and no log evidence. Mostly my own edits;
   possibly agent commits whose logs are gone (Claude Code keeps 30 days by default).

Only commits whose author email matches **me** are counted. That list lives in
`~/.config/ai-stats/authors.txt` (one regex per line), deliberately outside this
folder so the code holds no personal data. Falls back to `git config user.email`.
Override the path with `AI_STATS_AUTHORS`.

Metrics: **AI by commits** (how often I delegate) and **AI by lines changed**
(added + deleted; lockfiles, binaries and any file changing more than 5,000 lines
in one commit are ignored). Same commit in two clones counts once (by SHA).

---

## 3. Dashboard

KPIs, commits per month by model family, a **month-by-month table** (commits,
AI share by commits and by lines, lines per AI vs non-AI commit, top harnesses),
family share by commits vs lines, by harness, top models, by repo.
Neutral colors: No AI = slate, Unknown = hatched gray.

---

## 4. Known gaps

- DSF/FCP resolver work in `.work/` worktrees isn't scanned, and DSF commits
  carry no co-author line until #443 lands.
- Cloud agents (Codex cloud, Claude Code web, Cursor) need the rule in their own
  settings or in each repo's AGENTS.md/CLAUDE.md.
- Code pasted from a chat window (claude.ai, ChatGPT) looks like No AI.
- "AI-assisted" means an agent was involved, not that it wrote every line.

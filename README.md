# session-manager

A [Claude Code](https://docs.anthropic.com/en/docs/claude-code) plugin that tracks **PRDs and task progress across parallel copies of the same repo** — showing completed steps per branch, capturing the decisions behind each PRD, and never losing a session.

![The PRDs dashboard — every tracked PRD with its roll-up progress, status, and branches](docs/images/dashboard-prds.png)

## The Problem

You work across multiple copies of one repository (e.g. `my-app`, `my-app-2`, `my-app-3`), each on a different branch, each advancing the same plan differently. The hard parts:

- **No shared picture of the work.** Which copy has finished which tasks? A PRD's checklist lives in throwaway markdown that diverges per copy and gets deleted with the branch.
- **Lost reasoning.** The decisions that shaped a PRD vanish once the branch is merged.
- **Forgotten lessons.** Patterns and mistakes from one project never resurface in the next.
- **Fragile state.** A forgotten checkpoint shouldn't mean a lost session.

**session-manager** makes the PRD the tracked unit of work: author it, check off tasks as you go on each branch, save restore points with the decisions that led there, and see it all — completed steps marked — in a dashboard that aggregates across copies.

## How it works

The model is **explicit and command-driven** — you choose when state is saved — with an automatic **safety net** so a forgotten checkpoint never loses a session. All tracked state is **human-readable markdown written only through a tested CLI core** (no SQLite, no bespoke database).

```
CURATION — commands you drive
  /session-manager:track    author a PRD + task files, register it
  /session-manager:save     checkpoint: tick tasks, capture decisions, restore point
  /session-manager:resume   rebuild context from the latest checkpoint
  /session-manager:close    finalize: takeaway → CLAUDE.md / memory / knowledge index

PRESERVATION — hooks (automatic, lossless)
  SessionStart  one-line reminder of the PRD tracked on this repo + branch
  SessionEnd    archive the transcript + record the session, even with no save

RELIABILITY — a tested, zero-dependency CLI core
  The sole writer and parser of every structured file: atomic writes,
  append-only session logs, a rebuildable meta.json. The LLM composes
  semantic content; the CLI owns formatting and parsing.
```

## Installation

### Prerequisites

- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI
- Node.js (v18+) and Git

> **v2.0.0 namespace change:** commands are now `/session-manager:*` (previously `/claude-session-manager:*`).

### Option A: Install via `/plugin` (recommended)

1. Run `/plugin` in any Claude Code session
2. Select **"Add marketplace"** and enter the repo: `paull78/claude-session-manager`
3. Select the plugin to install and enable it
4. Restart Claude Code (or run `/clear`)

### Option B: Manual install via settings.json

Add the marketplace and enable the plugin in `~/.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "session-manager": {
      "source": { "source": "github", "repo": "paull78/claude-session-manager" }
    }
  },
  "enabledPlugins": {
    "session-manager@paull78": true
  }
}
```

Then restart Claude Code (or run `/clear`) so the hooks load.

## The loop

### 1. Track a PRD

```
/session-manager:track            # author a new PRD from scratch
/session-manager:track ./prd.md   # adopt an existing PRD markdown file
```

Authors a PRD and its task files using the bundled `authoring-a-prd` and `breaking-down-tasks` skills (adapted to emit a parser-stable format), writes them to the in-repo working copy (`.session-manager/<prd-slug>/`), and registers the PRD in the central store on this repo + branch.

### 2. Save a checkpoint

```
/session-manager:save
```

Ticks the task checkboxes you actually completed, distills the decisions made since the last save, writes a restore point (`checkpoint.md` + an append-only `session-log.md`), and mirrors everything to the durable central store. Reports e.g. *"Restore point saved — 7/12 tasks done, 3 decisions captured."*

### 3. Resume

```
/session-manager:resume
```

Rebuilds context from the latest checkpoint and classifies its validity — `fresh`, `stale`, or `drifted` (branch mismatch) — then presents a focused summary with a concrete next action.

### 4. Close

```
/session-manager:close
```

Generates a **takeaway** (summary, patterns, lessons, reusable snippets), then routes each section — generalized to strip project-specific names — to your repo's `CLAUDE.md`, Claude's memory, both, or nowhere, with your approval. Indexes it in the searchable knowledge base and marks the PRD completed.

### Utilities

```
/session-manager:setup       # first-time configuration
/session-manager:dashboard   # launch the web dashboard
```

## Preservation hooks

Two non-destructive lifecycle touches — neither blocks nor guesses:

| Hook | When | What |
|------|------|------|
| **SessionStart** | session opens (sync, ~50ms) | Injects a one-line reminder: *"Tracking PRD "X" on `main`: 5/12 done. Run /session-manager:save…"* |
| **SessionEnd** | session closes (async) | For every active PRD on this branch, archives the raw transcript and records the session — even if you never ran `save`. The lossless backstop. |

## Dashboard

```
/session-manager:dashboard
```

or standalone:

```bash
npx session-manager-dashboard
# or: node plugin/scripts/open-dashboard.js
```

A local, zero-dependency, dark-theme web app (localhost only). The **PRDs** tab lists every tracked PRD with its roll-up progress; expanding a PRD shows **each branch's checklist with completed steps marked**, the captured decisions, and the PRD document. (Overview / Sessions / Knowledge tabs remain for legacy session data and the takeaway index.)

Expanding a PRD shows the same plan advancing differently on each parallel copy — here `feature/sso` is 1/4 while `main` is 3/4 — with completed steps struck through, the decisions captured along the way, and the PRD document:

![Expanded PRD detail — per-branch checklists with completed steps marked, decisions, and the PRD document](docs/images/dashboard-prd-detail.png)

## Storage

Tracked state is plain markdown, written only through the CLI core.

**In-repo working copy** (gitignored — where you tick boxes):

```
<repo>/.session-manager/<prd-slug>/
  prd.md                 # the PRD document
  task-NN-*.md           # task files: ## Acceptance Criteria + ## Steps checkboxes
  checkpoint.md          # latest state (frontmatter + tagged sections)
  session-log.md         # append-only per-session history
```

**Central durable store** (survives repo-copy deletion, aggregates across copies):

```
~/.claude/session-manager/
  config.json                                  # repos, groups, resume mode
  knowledge-index.json                         # searchable takeaway index
  repos/<repoSlug>/prds/<prdId>/
    prd/v{n}.md                                # versioned PRD snapshots
    branches/<branch>/{task-NN-*.md, checkpoint.md, session-log.md}
    transcripts/<sessionId>.jsonl              # lossless backstop archive
    meta.json                                  # status, per-branch task counts, sessions
```

`meta.json` is the system of record for cross-branch progress and is **rebuildable** from the store (`sm.js rebuild`) if it is ever lost. The `repoSlug` is derived from the git remote, so parallel copies of the same repo resolve to one tracked unit.

## Reliability

This is where *"solid, doesn't lose pieces"* is enforced:

- **The CLI is the sole writer** of structured files → the format cannot drift.
- **Atomic writes** (temp + rename) on every structured write.
- **Append-only** session logs; `meta.json` is derived and rebuildable.
- **Lossless backstop** — the raw transcript is archived regardless of explicit saves.
- **A fixture-backed test suite** for the parser/CLI core (`cd plugin && npm test`).

## Compatibility

- Pure Node.js built-ins + POSIX bash — no external dependencies.
- Uses only the SessionStart and SessionEnd hooks; no conflicts with other plugins.
- The plugin reads Claude Code's transcripts but never modifies them.

## License

MIT — see [LICENSE](LICENSE)
